import { useEffect, useState } from 'react'
import Sheet from '../../components/Sheet'
import EditSheet from '../../components/EditSheet'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays, scheduled, isDone, stats } from '../../lib/habitStats'

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })
const Tick = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
const today = fmt(new Date())
const left = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(today + 'T00:00:00')) / 864e5)
const blank = { name: '', area: '', description: '', target_date: '', target_amount: '' }

// How consistent a linked habit has been over the last 28 days (0 to 1), or null if it hasn't had a chance yet
function consistency(h, L) {
  const made = fmt(new Date(h.created_at))
  if (h.schedule.type === 'weekly') {
    let done = 0
    for (let i = 0; i < 28; i++) { const s = addDays(today, -i); if (s < made) break; if (isDone(h, L[h.id + '|' + s])) done++ }
    const weeks = Math.min(4, Math.max(1, Math.ceil((new Date(today) - new Date(made)) / 864e5 / 7)))
    return Math.min(1, done / (h.schedule.times * weeks))
  }
  let due = 0, done = 0
  for (let i = 0; i < 28; i++) {
    const s = addDays(today, -i)
    if (s < made || !scheduled(h, s)) continue
    const l = L[h.id + '|' + s]
    if (l?.status === 'rest') continue
    due++; if (isDone(h, l)) done++
  }
  return due ? done / due : null
}
// One score: the average of whatever applies (tasks, milestones, habits, money)
function progress(g, D) {
  const parts = []
  const ts = D.tasks.filter((t) => t.goal_id === g.id && t.status !== 'skipped')
  if (ts.length) { const n = ts.filter((t) => t.status === 'done').length; parts.push({ k: 'Tasks', v: n / ts.length, label: `${n}/${ts.length}` }) }
  const ms = D.ms.filter((m) => m.goal_id === g.id)
  if (ms.length) { const n = ms.filter((m) => m.done).length; parts.push({ k: 'Milestones', v: n / ms.length, label: `${n}/${ms.length}` }) }
  const hv = D.habits.filter((h) => h.goal_id === g.id).map((h) => consistency(h, D.L)).filter((v) => v !== null)
  if (hv.length) { const a = hv.reduce((s, v) => s + v, 0) / hv.length; parts.push({ k: 'Habits', v: a, label: `${Math.round(a * 100)}%` }) }
  if (g.target_amount > 0) { const saved = D.tx.filter((t) => t.goal_id === g.id).reduce((s, t) => s + +t.amount, 0); parts.push({ k: 'Money', v: Math.min(1, saved / g.target_amount), label: `${inr(saved)} of ${inr(g.target_amount)}` }) }
  return { parts, pct: parts.length ? Math.round((parts.reduce((s, p) => s + p.v, 0) / parts.length) * 100) : null }
}

export default function Goals() {
  const [D, setD] = useState({ goals: [], ms: [], tasks: [], habits: [], L: {}, tx: [], notes: [] })
  const [area, setArea] = useState('all'), [openId, setOpenId] = useState(null), [ed, setEd] = useState(null), [cel, setCel] = useState(null)
  const [f, setF] = useState(blank), [mf, setMf] = useState({ title: '', due: '' }), [note, setNote] = useState('')

  const load = async () => {
    const [g, m, t, h, hl, tx, n] = await Promise.all([
      db.from('goals').select('*').order('created_at'),
      db.from('milestones').select('*').order('position').order('created_at'),
      db.from('tasks').select('id,title,status,goal_id,completed_at').is('parent_id', null).not('goal_id', 'is', null),
      db.from('habits').select('*').eq('archived', false).not('goal_id', 'is', null),
      db.from('habit_logs').select('*').gte('log_date', addDays(today, -120)),
      db.from('transactions').select('id,amount,txn_date,goal_id').eq('kind', 'saving').not('goal_id', 'is', null),
      db.from('goal_notes').select('*').order('created_at', { ascending: false }),
    ])
    setD({ goals: g.data || [], ms: m.data || [], tasks: t.data || [], habits: h.data || [],
      L: Object.fromEntries((hl.data || []).map((x) => [x.habit_id + '|' + x.log_date, x])), tx: tx.data || [], notes: n.data || [] })
  }
  useEffect(() => { load() }, [])

  const areas = [...new Set(D.goals.map((g) => g.area).filter(Boolean))].sort()
  const mine = (st) => D.goals.filter((g) => g.status === st && (area === 'all' || g.area === area))
  const active = mine('active'), paused = mine('paused'), achieved = mine('achieved')
  const scores = D.goals.filter((g) => g.status === 'active').map((g) => progress(g, D).pct).filter((p) => p !== null)
  const set = (g, p) => db.from('goals').update(p).eq('id', g.id).then(load)

  const addGoal = async (e) => {
    e.preventDefault()
    if (!f.name.trim()) return
    await db.from('goals').insert({ name: f.name.trim(), area: f.area.trim() || null, description: f.description.trim() || null, target_date: f.target_date || null, target_amount: parseFloat(f.target_amount) || null })
    setF(blank); load()
  }
  const addMs = async (g) => {
    if (!mf.title.trim()) return
    await db.from('milestones').insert({ goal_id: g.id, title: mf.title.trim(), due_date: mf.due || null, position: D.ms.filter((m) => m.goal_id === g.id).length })
    setMf({ title: '', due: '' }); load()
  }
  const addNote = async (g) => { if (!note.trim()) return; await db.from('goal_notes').insert({ goal_id: g.id, body: note.trim() }); setNote(''); load() }

  const timeline = (g) => [
    ...D.tasks.filter((t) => t.goal_id === g.id && t.status === 'done' && t.completed_at).map((t) => ({ d: t.completed_at, text: `Finished: ${t.title}` })),
    ...D.ms.filter((m) => m.goal_id === g.id && m.done_at).map((m) => ({ d: m.done_at, text: `Milestone reached: ${m.title}` })),
    ...D.tx.filter((t) => t.goal_id === g.id).map((t) => ({ d: t.txn_date, text: `Saved ${inr(t.amount)}` })),
    ...D.notes.filter((n) => n.goal_id === g.id).map((n) => ({ d: n.created_at, text: n.body, note: true })),
  ].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 12)

  const card = (g) => {
    const { parts, pct } = progress(g, D), open = openId === g.id, muted = g.status !== 'active'
    const hs = D.habits.filter((h) => h.goal_id === g.id), ts = D.tasks.filter((t) => t.goal_id === g.id), ms = D.ms.filter((m) => m.goal_id === g.id)
    return (
      <article key={g.id} className={`card goal ${muted ? 'muted' : ''}`}>
        <button className="goal-head" onClick={() => setOpenId(open ? null : g.id)}>
          <span className="row between"><strong>{g.name}</strong><b className="pct">{pct === null ? '–' : pct + '%'}</b></span>
          <progress value={pct || 0} max="100" />
          <span className="row meta">{g.area && <span className="chip">{g.area}</span>}
            {parts.map((p) => <span key={p.k}>{p.k} {p.label}</span>)}
            {g.target_date && g.status === 'active' && <span className={left(g.target_date) < 0 ? 'late' : ''}>{left(g.target_date) < 0 ? `${-left(g.target_date)} days overdue` : left(g.target_date) === 0 ? 'due today' : `${left(g.target_date)} days left`}</span>}
            {g.achieved_at && <span>Achieved {new Date(g.achieved_at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}</span>
        </button>
        {open && <div className="goal-body">
          {g.description && <p className="notes">{g.description}</p>}

          <h3 className="part">Milestones</h3>
          {ms.map((m) => <div key={m.id} className="row ag"><button className={`chk ${m.done ? 'on' : ''}`} aria-label="Toggle milestone"
            onClick={async () => { await db.from('milestones').update({ done: !m.done, done_at: m.done ? null : new Date().toISOString() }).eq('id', m.id); load() }}><Tick /></button>
            <span className={`grow ${m.done ? 'struck' : ''}`}>{m.title}</span>{m.due_date && <small className="meta">{m.due_date}</small>}
            <button className="x" onClick={async () => { await db.from('milestones').delete().eq('id', m.id); load() }} aria-label="Delete milestone">×</button></div>)}
          <div className="row"><input className="grow" placeholder="Add a milestone" value={mf.title} onChange={(e) => setMf({ ...mf, title: e.target.value })} />
            <input type="date" value={mf.due} onChange={(e) => setMf({ ...mf, due: e.target.value })} /><button className="chip on" onClick={() => addMs(g)}>Add</button></div>

          {(hs.length > 0 || ts.length > 0) && <h3 className="part">Working towards it</h3>}
          {hs.map((h) => { const s = stats(h, D.L, today); return <div key={h.id} className="row between"><span>{h.name}</span><small className="meta">{s.streak > 0 ? `${s.streak}${s.unit} streak · ` : ''}{s.label}</small></div> })}
          {ts.filter((t) => t.status !== 'done' && t.status !== 'skipped').map((t) => <div key={t.id} className="row between"><span>{t.title}</span><small className="meta">{t.status.replace('_', ' ')}</small></div>)}
          {ts.length > 0 && <small className="meta">{ts.filter((t) => t.status === 'done').length} of {ts.length} tasks done</small>}

          {g.target_amount > 0 && <><h3 className="part">Savings</h3>
            <progress value={Math.min(D.tx.filter((t) => t.goal_id === g.id).reduce((s, t) => s + +t.amount, 0), g.target_amount)} max={g.target_amount} />
            <small className="meta">{inr(D.tx.filter((t) => t.goal_id === g.id).reduce((s, t) => s + +t.amount, 0))} saved of {inr(g.target_amount)}. Add savings in Money.</small></>}

          <h3 className="part">Activity</h3>
          {timeline(g).length === 0 && <small className="meta">Nothing yet. Finishing tasks, reaching milestones and notes will show up here.</small>}
          {timeline(g).map((t, i) => <div key={i} className="tl"><small className="meta">{new Date(t.d).toLocaleDateString('en', { day: 'numeric', month: 'short' })}</small><span className={t.note ? 'notes' : ''}>{t.text}</span></div>)}
          <div className="row"><input className="grow" placeholder="Add a note on how it's going" value={note} onChange={(e) => setNote(e.target.value)} /><button className="chip on" onClick={() => addNote(g)}>Save</button></div>

          <div className="row goal-acts">
            {g.status === 'active' && <button className="primary" onClick={async () => { await set(g, { status: 'achieved', achieved_at: new Date().toISOString() }); setCel(g) }}>Mark achieved</button>}
            {g.status === 'active' && <button className="chip" onClick={() => set(g, { status: 'paused' })}>Pause</button>}
            {g.status === 'paused' && <button className="chip on" onClick={() => set(g, { status: 'active' })}>Resume</button>}
            {g.status === 'achieved' && <button className="chip" onClick={() => set(g, { status: 'active', achieved_at: null })}>Reopen</button>}
            <button className="link" onClick={() => setEd(g)}>Edit</button>
            <button className="link" onClick={async () => { if (window.confirm('Delete this goal? Habits and tasks stay, unlinked.')) { await db.from('goals').delete().eq('id', g.id); load() } }}>Delete</button>
          </div>
        </div>}
      </article>
    )
  }

  const groups = area === 'all' ? [...areas.map((a) => [a, active.filter((g) => g.area === a)]), ['Other', active.filter((g) => !g.area)]].filter(([, l]) => l.length) : [[area, active]]

  return (
    <section>
      <header className="bar"><h2>Goals</h2><span className="meta">{scores.length ? `${D.goals.filter((g) => g.status === 'active').length} active · ${Math.round(scores.reduce((s, v) => s + v, 0) / scores.length)}% average` : `${D.goals.filter((g) => g.status === 'active').length} active`}</span></header>
      {areas.length > 0 && <div className="row tagbar"><button className={area === 'all' ? 'chip on' : 'chip'} onClick={() => setArea('all')}>All</button>
        {areas.map((a) => <button key={a} className={area === a ? 'chip on' : 'chip'} onClick={() => setArea(a)}>{a}</button>)}</div>}
      {D.goals.length === 0 && <p className="empty">No goals yet. Tap + to set your first one, then link habits and tasks to it.</p>}
      {groups.map(([a, list]) => <div key={a}>{(areas.length > 0) && <h3 className="part">{a}</h3>}{list.map(card)}</div>)}
      {paused.length > 0 && <details className="card fold"><summary>Paused ({paused.length})</summary>{paused.map(card)}</details>}
      {achieved.length > 0 && <details className="card fold"><summary>Achieved ({achieved.length})</summary>{achieved.map(card)}</details>}

      {ed && <EditSheet title="Edit goal" onClose={() => setEd(null)}
        initial={{ name: ed.name, area: ed.area || '', description: ed.description || '', target_date: ed.target_date || '', target_amount: ed.target_amount || '' }}
        fields={[{ k: 'name', label: 'Name' }, { k: 'area', label: 'Life area (health, creative, money…)' }, { k: 'description', label: 'Why it matters', type: 'textarea' },
          { k: 'target_date', label: 'Target date', type: 'date' }, { k: 'target_amount', label: 'Savings target (₹, optional)', type: 'number' }]}
        onSave={async (v) => { await db.from('goals').update({ name: v.name.trim() || ed.name, area: v.area.trim() || null, description: v.description.trim() || null, target_date: v.target_date || null, target_amount: parseFloat(v.target_amount) || null }).eq('id', ed.id); load() }} />}

      {cel && <div className="celebrate-ov" onClick={() => setCel(null)}>
        <div className="burst">{[...Array(28)].map((_, i) => <i key={i} style={{ '--a': `${i * (360 / 28)}deg`, '--d': `${90 + (i % 3) * 45}px`, background: i % 2 ? 'var(--tang)' : '#fff' }} />)}</div>
        <small>Goal achieved</small><p className="qt">{cel.name}</p><small>tap to continue</small></div>}

      <Sheet label="Add goal"><form className="card form" onSubmit={addGoal}>
        <input placeholder="What do you want to achieve?" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input list="areas" placeholder="Life area (health, creative, money…)" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} />
        <datalist id="areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
        <textarea rows="2" placeholder="Why it matters (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <div className="row"><input type="date" value={f.target_date} onChange={(e) => setF({ ...f, target_date: e.target.value })} />
          <input type="number" placeholder="Savings target ₹ (optional)" value={f.target_amount} onChange={(e) => setF({ ...f, target_amount: e.target.value })} /></div>
        <button className="primary">Add goal</button>
      </form></Sheet>
    </section>
  )
}
