import { useEffect, useState } from 'react'
import Sheet from '../../components/Sheet'
import EditSheet from '../../components/EditSheet'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays, weekStart, scheduled, isDone, stats, missedYesterday } from '../../lib/habitStats'

const TABS = ['Today', 'Week', 'Month', 'Habits', 'Goals', 'Review']
const PARTS = ['morning', 'afternoon', 'evening', 'anytime']
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MON = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const blank = { name: '', goal_id: '', kind: 'check', target: 8, part: 'anytime', stype: 'daily', days: [], times: 3 }

export default function Habits() {
  const today = fmt(new Date())
  const [tab, setTab] = useState('Today')
  const [habits, setHabits] = useState([]), [goals, setGoals] = useState([]), [tasks, setTasks] = useState([])
  const [L, setL] = useState({}), [reviews, setReviews] = useState([])
  const [ws, setWs] = useState(weekStart(today))
  const [month, setMonth] = useState(today.slice(0, 7))
  const [f, setF] = useState(blank), [gf, setGf] = useState({ name: '', description: '', target_date: '' })
  const [ed, setEd] = useState(null)

  const load = async () => {
    const [h, g, t, l, r] = await Promise.all([
      db.from('habits').select('*').eq('archived', false).order('created_at'),
      db.from('goals').select('*').order('created_at'),
      db.from('tasks').select('id,title,status,goal_id').not('goal_id', 'is', null).is('parent_id', null),
      db.from('habit_logs').select('*').gte('log_date', addDays(today, -120)),
      db.from('weekly_reviews').select('*').order('week_start', { ascending: false }),
    ])
    setHabits(h.data || []); setGoals(g.data || []); setTasks(t.data || []); setReviews(r.data || [])
    setL(Object.fromEntries((l.data || []).map((x) => [x.habit_id + '|' + x.log_date, x])))
  }
  useEffect(() => { load() }, [])

  const put = async (h, date, patch) => {
    const key = h.id + '|' + date
    if (!patch) {
      await db.from('habit_logs').delete().eq('habit_id', h.id).eq('log_date', date)
      const n = { ...L }; delete n[key]; return setL(n)
    }
    const { data } = await db.from('habit_logs')
      .upsert({ habit_id: h.id, log_date: date, count: 1, status: 'done', ...patch }, { onConflict: 'habit_id,log_date' })
      .select().single()
    if (data) setL({ ...L, [key]: data })
  }
  // grid cell: empty/partial -> done -> rest day -> empty
  const cycle = (h, d) => {
    const l = L[h.id + '|' + d]
    if (l?.status === 'rest') return put(h, d, null)
    if (isDone(h, l)) return put(h, d, { status: 'rest', count: 0 })
    put(h, d, { count: h.kind === 'count' ? h.target_count : 1 })
  }

  const addHabit = async (e) => {
    e.preventDefault()
    if (!f.name.trim()) return
    const schedule = f.stype === 'daily' ? { type: 'daily' }
      : f.stype === 'weekdays' ? { type: 'weekdays', days: f.days.length ? f.days : [1, 2, 3, 4, 5] }
      : { type: 'weekly', times: Math.max(1, Math.min(7, +f.times)) }
    await db.from('habits').insert({
      name: f.name.trim(), goal_id: f.goal_id || null, kind: f.kind,
      target_count: f.kind === 'count' ? Math.max(1, +f.target) : 1, time_of_day: f.part, schedule,
    })
    setF(blank); load()
  }
  const addGoal = async (e) => {
    e.preventDefault()
    if (!gf.name.trim()) return
    await db.from('goals').insert({ name: gf.name.trim(), description: gf.description || null, target_date: gf.target_date || null })
    setGf({ name: '', description: '', target_date: '' }); load()
  }
  const sf = (k) => (e) => setF({ ...f, [k]: e.target.value })

  // weekly review nudge: Sunday = this week, Monday = last week
  const dow = new Date().getDay()
  const rw = dow === 0 ? weekStart(today) : dow === 1 ? addDays(weekStart(today), -7) : null
  const reviewDue = rw && !reviews.find((r) => r.week_start === rw)

  const due = habits.filter((h) => scheduled(h, today) || h.schedule.type === 'weekly')

  return (
    <section>
      <header className="bar">
        <h2>Habits</h2>
        <div className="seg">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      </header>

      {tab === 'Today' && <>
        {reviewDue && <button className="card nudge" onClick={() => { setWs(rw); setTab('Review') }}>It's review time. Look back on your week.</button>}
        {due.length === 0 && <p className="empty">No habits due today. Add one in the Habits tab.</p>}
        {PARTS.map((p) => {
          const rows = due.filter((h) => h.time_of_day === p)
          return rows.length > 0 && <div key={p}><h3 className="part">{p}</h3>{rows.map((h) => <Row key={h.id} h={h} L={L} today={today} put={put} />)}</div>
        })}
      </>}

      {tab === 'Week' && <>
        <div className="bar"><button className="chip" onClick={() => setWs(addDays(ws, -7))}>‹</button><strong>Week of {ws}</strong><button className="chip" onClick={() => setWs(addDays(ws, 7))}>›</button></div>
        <div className="scroll"><table className="grid"><thead><tr><th />
          {Array.from({ length: 7 }, (_, i) => <th key={i}>{MON[i]}<br />{+addDays(ws, i).slice(8)}</th>)}</tr></thead>
          <tbody>{habits.map((h) => <tr key={h.id}><td>{h.name}</td>
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDays(ws, i), l = L[h.id + '|' + d]
              const st = l?.status === 'rest' ? 'rest' : isDone(h, l) ? 'on' : l ? 'part' : ''
              const off = !scheduled(h, d) && h.schedule.type !== 'weekly'
              return <td key={d}><button className={`cell ${st} ${off ? 'off' : ''}`} disabled={d > today} onClick={() => cycle(h, d)}
                aria-label={`${h.name} ${d}`}>{st === 'rest' ? 'z' : st === 'on' ? '✓' : st === 'part' ? l.count : ''}</button></td>
            })}</tr>)}</tbody></table></div>
        <p className="meta">Tap a day to cycle: done, rest day (z), cleared. Rest days never break a streak.</p>
      </>}

      {tab === 'Month' && <Month habits={habits} L={L} today={today} month={month} setMonth={setMonth} />}

      {tab === 'Habits' && <>
        <Sheet label="Add habit"><form className="card form" onSubmit={addHabit}>
          <input placeholder="New habit (e.g. Evening walk)" value={f.name} onChange={sf('name')} />
          <div className="row">
            <select value={f.goal_id} onChange={sf('goal_id')}><option value="">No goal</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
            <select value={f.part} onChange={sf('part')}>{PARTS.map((p) => <option key={p}>{p}</option>)}</select>
            <select value={f.kind} onChange={sf('kind')}><option value="check">Yes / no</option><option value="count">Counted</option></select>
            {f.kind === 'count' && <input type="number" min="1" value={f.target} onChange={sf('target')} title="Daily target" />}
          </div>
          <div className="row">
            <select value={f.stype} onChange={sf('stype')}><option value="daily">Every day</option><option value="weekdays">Specific weekdays</option><option value="weekly">Weekly target</option></select>
            {f.stype === 'weekly' && <><input type="number" min="1" max="7" value={f.times} onChange={sf('times')} /><small>times a week, any days</small></>}
            {f.stype === 'weekdays' && DAYS.map((d, i) => <button type="button" key={d} className={f.days.includes(i) ? 'chip on' : 'chip'}
              onClick={() => setF({ ...f, days: f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i] })}>{d}</button>)}
          </div>
          <button className="primary">Add habit</button>
        </form></Sheet>
        {habits.map((h) => <div key={h.id} className="card row between"><span><strong>{h.name}</strong> <small>{h.time_of_day}</small> <button className="link" onClick={() => setEd({ type: 'habit', row: h })}>Edit</button></span>
          <button className="link" onClick={async () => { if (window.confirm('Archive this habit? Its history is kept.')) { await db.from('habits').update({ archived: true }).eq('id', h.id); load() } }}>Archive</button></div>)}
      </>}

      {tab === 'Goals' && <>
        <Sheet label="Add goal"><form className="card form" onSubmit={addGoal}>
          <input placeholder="New goal (e.g. Get fit)" value={gf.name} onChange={(e) => setGf({ ...gf, name: e.target.value })} />
          <textarea rows="2" placeholder="Why it matters (optional)" value={gf.description} onChange={(e) => setGf({ ...gf, description: e.target.value })} />
          <div className="row"><input type="date" value={gf.target_date} onChange={(e) => setGf({ ...gf, target_date: e.target.value })} /><button className="primary">Add goal</button></div>
        </form></Sheet>
        {goals.length === 0 && <p className="empty">No goals yet. Add one, then link habits and tasks to it.</p>}
        {goals.map((g) => (
          <article key={g.id} className="card">
            <div className="row between"><span className="row"><strong>{g.name}</strong><button className="link" onClick={() => setEd({ type: 'goal', row: g })}>Edit</button></span>
              <button className="link" onClick={async () => { if (window.confirm('Delete this goal? Habits and tasks stay, unlinked.')) { await db.from('goals').delete().eq('id', g.id); load() } }}>Delete</button></div>
            {g.description && <p className="notes">{g.description}</p>}
            {g.target_date && <small className="meta">Target {g.target_date}</small>}
            {habits.filter((h) => h.goal_id === g.id).map((h) => <div key={h.id} className="meta">Habit: {h.name}</div>)}
            {tasks.filter((t) => t.goal_id === g.id).map((t) => <div key={t.id} className="meta">Task: {t.title} ({t.status.replace('_', ' ')})</div>)}
          </article>
        ))}
      </>}

      {tab === 'Review' && <Review habits={habits} L={L} ws={ws} setWs={setWs} reviews={reviews} load={load} />}
      {ed?.type === 'habit' && <EditSheet title="Edit habit" onClose={() => setEd(null)}
        initial={{ name: ed.row.name, goal_id: ed.row.goal_id || '', time_of_day: ed.row.time_of_day, target_count: ed.row.target_count }}
        fields={[
          { k: 'name', label: 'Name' },
          { k: 'goal_id', label: 'Goal', type: 'select', options: [['', 'No goal'], ...goals.map((g) => [g.id, g.name])] },
          { k: 'time_of_day', label: 'Time of day', type: 'select', options: PARTS.map((p) => [p, p]) },
          { k: 'target_count', label: 'Daily target', type: 'number', show: () => ed.row.kind === 'count' },
        ]}
        onSave={async (v) => { await db.from('habits').update({ name: v.name.trim() || ed.row.name, goal_id: v.goal_id || null, time_of_day: v.time_of_day, target_count: Math.max(1, +v.target_count || 1) }).eq('id', ed.row.id); load() }} />}
      {ed?.type === 'goal' && <EditSheet title="Edit goal" onClose={() => setEd(null)}
        initial={{ name: ed.row.name, description: ed.row.description || '', target_date: ed.row.target_date || '' }}
        fields={[{ k: 'name', label: 'Name' }, { k: 'description', label: 'Why it matters', type: 'textarea' }, { k: 'target_date', label: 'Target date', type: 'date' }]}
        onSave={async (v) => { await db.from('goals').update({ name: v.name.trim() || ed.row.name, description: v.description || null, target_date: v.target_date || null }).eq('id', ed.row.id); load() }} />}
    </section>
  )
}

function Row({ h, L, today, put }) {
  const l = L[h.id + '|' + today], s = stats(h, L, today), rest = l?.status === 'rest', n = l?.count || 0
  return (
    <div className={`card hrow ${isDone(h, l) ? 'done' : ''}`}>
      <div className="grow">
        <strong>{h.name}</strong>
        <div className="meta">{s.streak > 0 && `${s.streak}${s.unit} streak · `}{s.label}</div>
        {missedYesterday(h, L, today) && <div className="late">Missed yesterday. Today is the one that matters.</div>}
      </div>
      {rest ? <small>Rest day</small> : h.kind === 'count' ? (
        <div className="row">
          <button className="chip" onClick={() => put(h, today, { count: Math.max(0, n - 1) })}>−</button>
          <span>{n}/{h.target_count}</span>
          <button className="chip" onClick={() => put(h, today, { count: n + 1 })}>+</button>
        </div>
      ) : (
        <button className={`tick ${isDone(h, l) ? 'on' : ''}`} onClick={() => put(h, today, isDone(h, l) ? null : { count: 1 })} aria-label={`Mark ${h.name} done`}>{isDone(h, l) ? '✓' : ''}</button>
      )}
      <button className="link" onClick={() => put(h, today, rest ? null : { status: 'rest', count: 0 })}>{rest ? 'Undo' : 'Rest'}</button>
    </div>
  )
}

function Month({ habits, L, today, month, setMonth }) {
  const [y, m] = month.split('-').map(Number)
  const off = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const cells = [...Array(off).fill(null), ...Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)]
  const daily = habits.filter((h) => h.schedule.type !== 'weekly')
  const shift = (k) => setMonth(fmt(new Date(y, m - 1 + k, 1)).slice(0, 7))
  return <>
    <div className="bar"><button className="chip" onClick={() => shift(-1)}>‹</button>
      <strong>{new Date(y, m - 1, 1).toLocaleString('en', { month: 'long', year: 'numeric' })}</strong>
      <button className="chip" onClick={() => shift(1)}>›</button></div>
    <div className="heat">{MON.map((d) => <small key={d}>{d}</small>)}
      {cells.map((s, i) => {
        if (!s) return <i key={i} />
        let due = 0, done = 0
        if (s <= today) daily.forEach((h) => {
          if (s < fmt(new Date(h.created_at)) || !scheduled(h, s)) return
          const l = L[h.id + '|' + s]
          if (l?.status === 'rest') return
          due++; if (isDone(h, l)) done++
        })
        const r = due ? done / due : null
        return <div key={s} className="day" title={due ? `${done} of ${due} habits` : ''}
          style={r === null ? {} : { background: `color-mix(in srgb, var(--accent) ${Math.round(r * 100)}%, var(--soft))`, color: r > 0.5 ? 'var(--accent-ink)' : 'inherit' }}>{+s.slice(8)}</div>
      })}</div>
    <p className="meta">Darker means more of that day's habits done. Weekly-target habits and rest days aren't counted here.</p>
  </>
}

function Review({ habits, L, ws, setWs, reviews, load }) {
  const cur = reviews.find((r) => r.week_start === ws)
  const [a, setA] = useState(''), [b, setB] = useState('')
  useEffect(() => { setA(cur?.worked || ''); setB(cur?.adjust || '') }, [ws, reviews])
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i))
  const save = async () => {
    if (cur) await db.from('weekly_reviews').update({ worked: a, adjust: b }).eq('id', cur.id)
    else await db.from('weekly_reviews').insert({ week_start: ws, worked: a, adjust: b })
    load()
  }
  return <>
    <div className="bar"><button className="chip" onClick={() => setWs(addDays(ws, -7))}>‹</button><strong>Week of {ws}</strong><button className="chip" onClick={() => setWs(addDays(ws, 7))}>›</button></div>
    <div className="card">
      {habits.length === 0 && <span className="meta">No habits yet.</span>}
      {habits.map((h) => {
        const done = days.filter((d) => isDone(h, L[h.id + '|' + d])).length
        const plan = h.schedule.type === 'weekly' ? h.schedule.times : days.filter((d) => scheduled(h, d)).length
        return <div key={h.id} className="row between"><span>{h.name}</span><span>{done} of {plan}</span></div>
      })}
    </div>
    <div className="card form">
      <label>What worked this week?<textarea rows="3" value={a} onChange={(e) => setA(e.target.value)} /></label>
      <label>What will you adjust next week?<textarea rows="3" value={b} onChange={(e) => setB(e.target.value)} /></label>
      <button className="primary" onClick={save}>Save review</button>
    </div>
  </>
}
