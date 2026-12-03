import { useEffect, useState } from 'react'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays, scheduled, isDone } from '../../lib/habitStats'
import { WHEEL, COLOR } from './wheel'
import EditSheet from '../../components/EditSheet'

const arc = (a0, a1, r0, r1) => {
  const p = (r, a) => [r * Math.sin(a), -r * Math.cos(a)]
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0)
  const big = a1 - a0 > Math.PI ? 1 : 0
  return `M${x0} ${y0}A${r1} ${r1} 0 ${big} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${big} 0 ${x3} ${y3}Z`
}
export function Ring({ items, r0, r1, color, sel, pick }) {
  const step = (2 * Math.PI) / items.length, r = (r0 + r1) / 2
  return items.map((it, i) => {
    const a0 = i * step + 0.01, a1 = (i + 1) * step - 0.01, m = (a0 + a1) / 2
    return (
      <g key={it} onClick={() => pick(it)} style={{ cursor: 'pointer' }}>
        <path d={arc(a0, a1, r0, r1)} fill={color(it)} stroke={sel === it ? '#2b2140' : 'var(--card)'} strokeWidth={sel === it ? 3 : 2} />
        <text x={r * Math.sin(m)} y={-r * Math.cos(m)} textAnchor="middle" dominantBaseline="middle" fontSize="12" fontWeight="700" fill="#2b2140">{it}</text>
      </g>
    )
  })
}

const top = (ls) => {
  const c = {}; ls.forEach((l) => (c[l.core] = (c[l.core] || 0) + 1))
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0]
}
const avg = (ls) => { const e = ls.filter((l) => l.energy); return e.length ? (e.reduce((s, l) => s + l.energy, 0) / e.length).toFixed(1) : '–' }

export default function Mood() {
  const today = fmt(new Date())
  const [tab, setTab] = useState('Log')
  const [logs, setLogs] = useState([]), [habits, setHabits] = useState([]), [H, setH] = useState({})
  const [p, setP] = useState({}), [energy, setEnergy] = useState(3), [note, setNote] = useState('')
  const [range, setRange] = useState(30), [month, setMonth] = useState(today.slice(0, 7))
  const [ed, setEd] = useState(null)

  const load = async () => {
    const [m, h, hl] = await Promise.all([
      db.from('mood_logs').select('*').gte('log_date', addDays(today, -120)).order('logged_at'),
      db.from('habits').select('*'),
      db.from('habit_logs').select('*').gte('log_date', addDays(today, -120)),
    ])
    setLogs(m.data || []); setHabits(h.data || [])
    setH(Object.fromEntries((hl.data || []).map((x) => [x.habit_id + '|' + x.log_date, x])))
  }
  useEffect(() => { load() }, [])

  const save = async () => {
    if (!p.core) return
    await db.from('mood_logs').insert({ log_date: today, core: p.core, secondary: p.sec || null, tertiary: p.ter || null, energy, note: note.trim() || null })
    setP({}); setNote(''); setEnergy(3); load()
  }
  const byDay = {}
  logs.forEach((l) => (byDay[l.log_date] ||= []).push(l))

  // Mood vs habits: split days by how many of that day's habits were done
  const ratio = (s) => {
    let due = 0, done = 0
    habits.filter((h) => h.schedule.type !== 'weekly').forEach((h) => {
      if (s < fmt(new Date(h.created_at)) || !scheduled(h, s)) return
      const l = H[h.id + '|' + s]
      if (l?.status === 'rest') return
      due++; if (isDone(h, l)) done++
    })
    return due ? done / due : null
  }
  const hi = [], lo = []
  Object.entries(byDay).forEach(([d, ls]) => { const r = ratio(d); if (r !== null) (r >= 0.7 ? hi : lo).push(ls) })

  const [y, mo] = month.split('-').map(Number)
  const off = (new Date(y, mo - 1, 1).getDay() + 6) % 7
  const cells = [...Array(off).fill(null), ...Array.from({ length: new Date(y, mo, 0).getDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)]
  const shift = (k) => setMonth(fmt(new Date(y, mo - 1 + k, 1)).slice(0, 7))

  const inRange = logs.filter((l) => l.log_date > addDays(today, -range))
  const energyDays = Array.from({ length: 30 }, (_, i) => { const d = addDays(today, i - 29); const e = (byDay[d] || []).filter((l) => l.energy); return e.length ? [i, e.reduce((s, l) => s + l.energy, 0) / e.length] : null }).filter(Boolean)
  const pt = ([i, v]) => `${10 + (i / 29) * 280},${90 - ((v - 1) / 4) * 80}`

  return (
    <section>
      <header className="bar"><h2>Mood</h2>
        <div className="seg">{['Log', 'Charts'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      </header>

      {tab === 'Log' && <>
        <div className="card">
          <p className="meta">Tap the centre ring, then keep tapping outward to get more specific.</p>
          <svg viewBox="-200 -200 400 400" className="wheel" role="img" aria-label="Feeling wheel">
            <Ring items={Object.keys(WHEEL)} r0={35} r1={90} color={(c) => COLOR[c]} sel={p.core} pick={(c) => setP({ core: c })} />
            {p.core && <Ring items={Object.keys(WHEEL[p.core])} r0={90} r1={145} color={() => COLOR[p.core]} sel={p.sec} pick={(s) => setP({ core: p.core, sec: s })} />}
            {p.sec && <Ring items={WHEEL[p.core][p.sec]} r0={145} r1={195} color={() => COLOR[p.core]} sel={p.ter} pick={(t) => setP({ ...p, ter: t })} />}
          </svg>
          <strong className="pick">{p.core ? [p.core, p.sec, p.ter].filter(Boolean).join(' › ') : 'Nothing picked yet'}</strong>
          <div className="row"><span>Energy</span><small>low</small>
            {[1, 2, 3, 4, 5].map((n) => <button key={n} className={energy === n ? 'chip on' : 'chip'} onClick={() => setEnergy(n)}>{n}</button>)}<small>high</small></div>
          <textarea rows="2" placeholder="What's behind it? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="primary" disabled={!p.core} onClick={save}>Save mood</button>
        </div>
        <h3 className="part">Today</h3>
        {(byDay[today] || []).length === 0 && <p className="empty">No moods logged today yet.</p>}
        {(byDay[today] || []).map((l) => (
          <div key={l.id} className="card row between">
            <span><span className="dot" style={{ background: COLOR[l.core] }} /> {[l.core, l.secondary, l.tertiary].filter(Boolean).join(' › ')}
              <small className="meta"> · energy {l.energy} · {new Date(l.logged_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
              {l.note && <div className="notes">{l.note}</div>}</span>
            <span className="row"><button className="link" onClick={() => setEd(l)}>Edit</button><button className="link" onClick={async () => { await db.from('mood_logs').delete().eq('id', l.id); load() }}>Delete</button></span>
          </div>
        ))}
      </>}

      {tab === 'Charts' && <>
        <h3 className="part">Mood calendar</h3>
        <div className="bar"><button className="chip" onClick={() => shift(-1)}>‹</button>
          <strong>{new Date(y, mo - 1, 1).toLocaleString('en', { month: 'long', year: 'numeric' })}</strong>
          <button className="chip" onClick={() => shift(1)}>›</button></div>
        <div className="heat">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <small key={d}>{d}</small>)}
          {cells.map((s, i) => { if (!s) return <i key={i} />; const c = top(byDay[s] || []); return <div key={s} className="day" title={c || ''} style={c ? { background: COLOR[c], color: '#2b2140' } : {}}>{+s.slice(8)}</div> })}</div>

        <h3 className="part">Emotion breakdown</h3>
        <div className="row">{[7, 30, 90].map((r) => <button key={r} className={range === r ? 'chip on' : 'chip'} onClick={() => setRange(r)}>{r} days</button>)}</div>
        {inRange.length === 0 ? <p className="empty">No moods in this period.</p> : Object.keys(WHEEL).map((c) => {
          const n = inRange.filter((l) => l.core === c).length
          return <div key={c} className="hbar"><span>{c}</span><div><i style={{ width: `${(n / inRange.length) * 100}%`, background: COLOR[c] }} /></div><small>{Math.round((n / inRange.length) * 100)}%</small></div>
        })}

        <h3 className="part">Energy over time (30 days)</h3>
        {energyDays.length < 2 ? <p className="empty">Log energy on a few different days to see a line.</p> :
          <svg viewBox="0 0 300 100" className="line"><polyline points={energyDays.map(pt).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" />
            {energyDays.map((d, i) => <circle key={i} cx={pt(d).split(',')[0]} cy={pt(d).split(',')[1]} r="3" fill="var(--accent)" />)}</svg>}

        <h3 className="part">Mood vs habits</h3>
        {hi.length === 0 || lo.length === 0 ? <p className="empty">Needs days with mood logs both when you did most of your habits and when you didn't.</p> :
          <table className="grid"><thead><tr><th /><th>Days</th><th>Avg energy</th><th>Most common feeling</th></tr></thead><tbody>
            {[['Most habits done (70%+)', hi], ['Fewer habits done', lo]].map(([n, g]) => <tr key={n}><td>{n}</td><td>{g.length}</td><td>{avg(g.flat())}</td><td>{top(g.flat())}</td></tr>)}</tbody></table>}
        <p className="meta">Patterns, not proof. Other things affect both mood and habits.</p>
      </>}

      {ed && <EditSheet title="Edit mood" onClose={() => setEd(null)}
        initial={{ core: ed.core, secondary: ed.secondary || '', tertiary: ed.tertiary || '', energy: ed.energy || '', note: ed.note || '' }}
        fields={[
          { k: 'core', label: 'Feeling', type: 'select', options: Object.keys(WHEEL).map((c) => [c, c]), resets: ['secondary', 'tertiary'] },
          { k: 'secondary', label: 'More specific', type: 'select', resets: ['tertiary'], options: (f) => [['', '(none)'], ...Object.keys(WHEEL[f.core] || {}).map((c) => [c, c])] },
          { k: 'tertiary', label: 'Most specific', type: 'select', options: (f) => [['', '(none)'], ...((WHEEL[f.core] || {})[f.secondary] || []).map((c) => [c, c])] },
          { k: 'energy', label: 'Energy', type: 'select', options: [['', '(none)'], [1, '1 low'], [2, '2'], [3, '3'], [4, '4'], [5, '5 high']] },
          { k: 'note', label: 'Note', type: 'textarea' },
        ]}
        onSave={async (v) => { await db.from('mood_logs').update({ core: v.core, secondary: v.secondary || null, tertiary: v.tertiary || null, energy: v.energy ? +v.energy : null, note: v.note.trim() || null }).eq('id', ed.id); load() }} />}
    </section>
  )
}

export function Wheel({ p, setP }) {
  return (
    <svg viewBox="-200 -200 400 400" className="wheel" role="img" aria-label="Feeling wheel">
      <Ring items={Object.keys(WHEEL)} r0={35} r1={90} color={(c) => COLOR[c]} sel={p.core} pick={(c) => setP({ core: c })} />
      {p.core && <Ring items={Object.keys(WHEEL[p.core])} r0={90} r1={145} color={() => COLOR[p.core]} sel={p.sec} pick={(s) => setP({ core: p.core, sec: s })} />}
      {p.sec && <Ring items={WHEEL[p.core][p.sec]} r0={145} r1={195} color={() => COLOR[p.core]} sel={p.ter} pick={(t) => setP({ ...p, ter: t })} />}
    </svg>
  )
}
