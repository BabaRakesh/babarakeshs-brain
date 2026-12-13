import { useState } from 'react'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { toCSV } from '../../lib/csv'
import { makeZip } from '../../lib/zip'

// Dependency order matters for restoring (parents before the rows that point at them).
// The Google login (google_tokens) is deliberately never included.
const TABLES = ['goals', 'milestones', 'goal_notes', 'tags', 'accounts', 'categories', 'foods', 'habits', 'recurring', 'tasks', 'mood_logs', 'gratitude_entries', 'habit_logs',
  'weekly_reviews', 'monthly_reviews', 'quotes', 'daily_entries', 'transactions', 'budgets', 'meal_logs', 'meal_plans', 'weights', 'measurements', 'body_profile']
const CONFLICT = { body_profile: 'user_id', weights: 'user_id,log_date', habit_logs: 'habit_id,log_date', budgets: 'user_id,category_id', daily_entries: 'user_id,entry_date', monthly_reviews: 'user_id,month_start' }
const pk = (t) => (t === 'body_profile' ? 'user_id' : 'id')

async function fetchAll(t) {
  let out = [], from = 0
  for (;;) {
    const { data, error } = await db.from(t).select('*').order(pk(t)).range(from, from + 999)
    if (error) throw new Error(`${t}: ${error.message}`)
    out = out.concat(data || [])
    if (!data || data.length < 1000) break
    from += 1000
  }
  return out
}
const save = (blob, name) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export default function Backup() {
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState(''), [res, setRes] = useState([])
  const last = localStorage.getItem('last_backup')

  const download = async (kind) => {
    setBusy(kind); setMsg(''); setRes([])
    try {
      const tables = {}
      for (const t of TABLES) tables[t] = await fetchAll(t)
      const data = { app: 'babarakeshs-brain', version: 1, exported_at: new Date().toISOString(), tables }
      const day = fmt(new Date()), json = JSON.stringify(data, null, 1), enc = new TextEncoder()
      if (kind === 'json') save(new Blob([json], { type: 'application/json' }), `brain-backup-${day}.json`)
      else {
        const files = Object.entries(tables).filter(([, rows]) => rows.length).map(([t, rows]) => {
          const cols = [...new Set(rows.flatMap(Object.keys))]
          const csv = toCSV([cols, ...rows.map((r) => cols.map((c) => (r[c] !== null && typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])))])
          return { name: `${t}.csv`, data: enc.encode('\uFEFF' + csv) }
        })
        files.push({ name: 'backup.json', data: enc.encode(json) })
        save(makeZip(files), `brain-backup-${day}.zip`)
      }
      localStorage.setItem('last_backup', new Date().toISOString())
      setMsg(`Backed up ${Object.values(tables).reduce((s, r) => s + r.length, 0)} records.`)
    } catch (e) { setMsg(`Backup failed: ${e.message}`) }
    setBusy('')
  }

  const restore = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file || !window.confirm('Restore from this file? Anything already in your journal is kept. Only missing records are added.')) return
    setBusy('restore'); setRes([]); setMsg('')
    try {
      const data = JSON.parse(await file.text())
      if (data.app !== 'babarakeshs-brain' || !data.tables) throw new Error('This is not a Brain backup file.')
      const { data: { user } } = await db.auth.getUser()
      const out = []
      for (const t of TABLES) {
        const rows = (data.tables[t] || []).map((r) => ({ ...r, user_id: user.id }))
        if (!rows.length) continue
        if (t === 'tasks' || t === 'categories') rows.sort((a, b) => (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0)) // parents first
        const opt = { onConflict: CONFLICT[t] || 'id', ignoreDuplicates: true }
        let added = 0, failed = 0
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500)
          const { data: ins, error } = await db.from(t).upsert(chunk, opt).select()
          if (!error) { added += ins?.length || 0; continue }
          for (const r of chunk) { // one bad row shouldn't stop the rest
            const { data: one, error: er } = await db.from(t).upsert(r, opt).select()
            if (er) failed++; else added += one?.length || 0
          }
        }
        out.push(`${t.replace('_', ' ')}: ${added} added, ${rows.length - added - failed} already there${failed ? `, ${failed} could not be restored` : ''}`)
      }
      setRes(out)
      setMsg('Restore finished. Reload the app to see everything.')
    } catch (err) { setMsg(`Restore failed: ${err.message}`) }
    setBusy('')
  }

  return (
    <section>
      <header className="bar"><h2>Backup</h2></header>
      <div className="card">
        <strong>Back up everything</strong>
        <p className="notes">Tasks, habits, moods, gratitude, money, meals, weight, goals and your settings. Your Google login is never included.</p>
        <small className="meta">{last ? `Last backup: ${new Date(last).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'No backup yet.'}</small>
        <div className="row">
          <button className="primary" disabled={!!busy} onClick={() => download('zip')}>{busy === 'zip' ? 'Preparing…' : 'Download everything (.zip)'}</button>
          <button className="chip" disabled={!!busy} onClick={() => download('json')}>{busy === 'json' ? 'Preparing…' : 'JSON only'}</button>
        </div>
        <small className="meta">The zip has a spreadsheet (CSV) for each section, ready for Excel or Sheets, plus the complete backup.json.</small>
      </div>
      <div className="card">
        <strong>Restore from a backup</strong>
        <p className="notes">Choose a backup.json file. Nothing you already have is changed or duplicated.</p>
        <input type="file" accept=".json,application/json" disabled={!!busy} onChange={restore} />
        {busy === 'restore' && <small className="meta">Restoring… this can take a minute.</small>}
      </div>
      {msg && <p className={msg.includes('failed') ? 'late' : 'meta'}>{msg}</p>}
      {res.length > 0 && <div className="card">{res.map((r) => <small key={r} className="meta">{r}</small>)}</div>}
      <p className="meta">Tip: keep a copy somewhere outside the app, like Google Drive, once a month.</p>
    </section>
  )
}
