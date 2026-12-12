import { useEffect, useState } from 'react'
import { supabase as db } from '../../supabase'
import { fmt, nextDate } from '../../lib/dates'
import { addDays, scheduled, isDone } from '../../lib/habitStats'
import { WHEEL, COLOR } from '../mood/wheel'
import Icon from '../../components/Icon'
import { quoteOfDay } from '../quotes/quoteKit'

// Placeholder lines (proverbs) until your own quote collection arrives
const QUOTES = ['A journey of a thousand miles begins with a single step.', 'Well begun is half done.', 'Fall seven times, stand up eight.',
  'Slow and steady wins the race.', 'This too shall pass.', 'Do what you can, with what you have, where you are.', 'Little by little, a little becomes a lot.', 'Every day is a fresh start.']
const PROMPTS = ['What was the best part of today?', 'What did you learn today?', 'What is on your mind right now?', 'What are you proud of today?', 'What would you do differently?', 'Who made your day better?']

export const getEntry = async (date) => (await db.from('daily_entries').select('*').eq('entry_date', date).maybeSingle()).data
export async function saveEntry(date, patch) {
  const ex = await getEntry(date)
  if (ex) await db.from('daily_entries').update(patch).eq('id', ex.id)
  else await db.from('daily_entries').insert({ entry_date: date, ...patch })
}
const setTask = async (t, done) => {
  await db.from('tasks').update({ status: done ? 'done' : 'todo', completed_at: done ? new Date().toISOString() : null }).eq('id', t.id)
  if (done && t.repeat && t.due_date) { const { id, created_at, completed_at, ...rest } = t; await db.from('tasks').insert({ ...rest, status: 'todo', due_date: nextDate(t.due_date, t.repeat) }) }
}
const Tick = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>

export function DayCard({ today, events = [], onChange }) {
  const [entry, setEntry] = useState(null), [top, setTop] = useState([]), [flow, setFlow] = useState(null)
  const hour = new Date().getHours()
  const load = async () => {
    const e = await getEntry(today)
    setEntry(e)
    const ids = e?.top3 || []
    if (ids.length) { const { data } = await db.from('tasks').select('*').in('id', ids); setTop(ids.map((i) => data?.find((t) => t.id === i)).filter(Boolean)) } else setTop([])
  }
  useEffect(() => { load() }, [])
  const morning = hour < 12 && !entry?.morning_done_at, evening = hour >= 18 && !entry?.evening_done_at
  const close = async () => { setFlow(null); await load(); onChange?.() }
  const card = (kind, icon, title, sub) => (
    <button className="card day-card" onClick={() => setFlow(kind)}>
      <span className="ic"><Icon name={icon} size={22} /></span><span className="t"><strong>{title}</strong><small className="meta">{sub}</small></span><b>Start</b>
    </button>
  )
  return (
    <>
      {morning && card('morning', 'sun', 'Good morning', 'A minute to set up your day')}
      {evening && card('evening', 'moon', 'Close your day', 'Reflect, write, and plan tomorrow')}
      {entry?.intention && <div className="card"><span className="part" style={{ margin: 0 }}>Today's intention</span><strong className="quote">{entry.intention}</strong></div>}
      {top.length > 0 && <div className="card"><span className="part" style={{ margin: 0 }}>Top 3 for today</span>
        {top.map((t) => <div key={t.id} className="row ag"><button className={`chk ${t.status === 'done' ? 'on' : ''}`} aria-label="Toggle done"
          onClick={async () => { await setTask(t, t.status !== 'done'); load(); onChange?.() }}><Tick /></button><span className={t.status === 'done' ? 'struck' : ''}>{t.title}</span></div>)}</div>}
      <div className="row"><button className="link" onClick={() => setFlow('morning')}>Morning start</button><button className="link" onClick={() => setFlow('evening')}>Evening close</button></div>
      {flow && <Flow kind={flow} today={today} entry={entry} events={events} onClose={close} />}
    </>
  )
}

function Flow({ kind, today, entry, events, onClose }) {
  const steps = kind === 'morning' ? ['intention', 'mood', 'glance'] : ['review', 'mood', 'gratitude', 'journal', 'tomorrow']
  const [i, setI] = useState(0)
  const last = i === steps.length - 1
  const finish = async () => { await saveEntry(today, { [kind === 'morning' ? 'morning_done_at' : 'evening_done_at']: new Date().toISOString() }); onClose() }
  const next = () => (last ? finish() : setI(i + 1))
  const foot = (save) => (
    <div className="row between foot">
      <button className="link" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
      <span className="row"><button className="link" onClick={next}>Skip</button>
        <button className="primary" onClick={async () => { if (save) await save(); next() }}>{last ? 'Finish' : 'Next'}</button></span>
    </div>
  )
  const step = steps[i], P = { today, entry, foot, kind }
  return (
    <div className="scrim"><div className="sheet flow">
      <div className="sheet-bar"><strong>{kind === 'morning' ? 'Morning start' : 'Evening close'}</strong><button className="link" onClick={onClose}>Close</button></div>
      <div className="steps">{steps.map((s, k) => <i key={s} className={k <= i ? 'on' : ''} />)}</div>
      {step === 'intention' && <Intention {...P} />}
      {step === 'mood' && <MoodStep {...P} />}
      {step === 'glance' && <Glance {...P} events={events} />}
      {step === 'review' && <Review {...P} />}
      {step === 'gratitude' && <Gratitude {...P} />}
      {step === 'journal' && <Journal {...P} />}
      {step === 'tomorrow' && <Tomorrow {...P} />}
    </div></div>
  )
}

function Intention({ today, entry, foot }) {
  const [v, setV] = useState(entry?.intention || '')
  return <><h3>What would make today a good day?</h3>
    <textarea rows="2" placeholder="One line is plenty" value={v} onChange={(e) => setV(e.target.value)} />
    {foot(async () => { if (v.trim()) await saveEntry(today, { intention: v.trim() }) })}</>
}

function MoodStep({ today, kind, foot }) {
  const [core, setCore] = useState(''), [energy, setEnergy] = useState(3)
  return <><h3>How are you feeling?</h3>
    <div className="row">{Object.keys(WHEEL).map((c) => <button key={c} className={`badge feel ${core === c ? 'pickd' : ''}`} style={{ background: COLOR[c] }} onClick={() => setCore(c)}>{c}</button>)}</div>
    <div className="row"><span className="meta">Energy</span><small className="meta">low</small>{[1, 2, 3, 4, 5].map((n) => <button key={n} className={energy === n ? 'chip on' : 'chip'} onClick={() => setEnergy(n)}>{n}</button>)}<small className="meta">high</small></div>
    {foot(async () => { if (core) await db.from('mood_logs').insert({ log_date: today, core, energy, note: kind === 'morning' ? 'Morning check-in' : 'Evening check-in' }) })}</>
}

function Glance({ today, events, foot }) {
  const [habits, setHabits] = useState([]), [tasks, setTasks] = useState([]), [mem, setMem] = useState([]), [qd, setQd] = useState(null)
  useEffect(() => { quoteOfDay(today).then(setQd) }, [])
  useEffect(() => { (async () => {
    const d = new Date(today + 'T00:00:00')
    const mAgo = fmt(new Date(d.getFullYear(), d.getMonth() - 1, d.getDate())), yAgo = fmt(new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()))
    const [h, t, m] = await Promise.all([
      db.from('habits').select('*').eq('archived', false), db.from('tasks').select('id,title').is('parent_id', null).eq('due_date', today).in('status', ['todo', 'in_progress']),
      db.from('daily_entries').select('*').in('entry_date', [addDays(today, -7), mAgo, yAgo]),
    ])
    setHabits((h.data || []).filter((x) => scheduled(x, today))); setTasks(t.data || [])
    const lab = { [addDays(today, -7)]: 'A week ago', [mAgo]: 'A month ago', [yAgo]: 'A year ago' }
    setMem((m.data || []).filter((e) => e.highlight || e.journal || e.intention).map((e) => ({ k: e.id, label: lab[e.entry_date], text: e.highlight || e.journal || e.intention })))
  })() }, [])
  const doy = Math.floor((new Date(today + 'T00:00:00') - new Date(new Date(today).getFullYear(), 0, 0)) / 864e5)
  return <><h3>Your day at a glance</h3>
    <p className="quote">{qd ? qd.text : QUOTES[doy % QUOTES.length]}</p>{qd?.author && <small className="meta">{qd.author}</small>}
    <div className="card"><span className="meta">{habits.length} habits today{habits.length ? `: ${habits.slice(0, 4).map((h) => h.name).join(', ')}${habits.length > 4 ? '…' : ''}` : ''}</span>
      <span className="meta">{tasks.length} tasks due{tasks.length ? `: ${tasks.slice(0, 3).map((t) => t.title).join(', ')}${tasks.length > 3 ? '…' : ''}` : ''}</span>
      {events.slice(0, 4).map((e) => <span key={e.id} className="meta">{e.start?.dateTime ? new Date(e.start.dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'All day'} · {e.summary}</span>)}</div>
    {mem.length > 0 && <div className="card"><span className="part" style={{ margin: 0 }}>On this day</span>{mem.map((m) => <div key={m.k}><small className="meta">{m.label}</small><p className="notes" style={{ margin: 0 }}>{m.text.length > 160 ? m.text.slice(0, 160) + '…' : m.text}</p></div>)}</div>}
    {foot()}</>
}

function Review({ today, foot }) {
  const [tasks, setTasks] = useState([]), [habits, setHabits] = useState([]), [L, setL] = useState({})
  const load = async () => {
    const [t, h, l] = await Promise.all([
      db.from('tasks').select('*').is('parent_id', null).eq('due_date', today).neq('status', 'skipped'),
      db.from('habits').select('*').eq('archived', false).order('created_at'), db.from('habit_logs').select('*').eq('log_date', today)])
    setTasks(t.data || []); setHabits((h.data || []).filter((x) => scheduled(x, today))); setL(Object.fromEntries((l.data || []).map((x) => [x.habit_id, x])))
  }
  useEffect(() => { load() }, [])
  const tickH = async (h) => {
    if (isDone(h, L[h.id])) await db.from('habit_logs').delete().eq('habit_id', h.id).eq('log_date', today)
    else await db.from('habit_logs').upsert({ habit_id: h.id, log_date: today, count: h.kind === 'count' ? h.target_count : 1, status: 'done' }, { onConflict: 'habit_id,log_date' })
    load()
  }
  return <><h3>How did today go?</h3>
    {tasks.length + habits.length === 0 && <p className="empty">Nothing was planned for today.</p>}
    {tasks.map((t) => <div key={t.id} className="row ag"><button className={`chk ${t.status === 'done' ? 'on' : ''}`} onClick={async () => { await setTask(t, t.status !== 'done'); load() }} aria-label="Toggle done"><Tick /></button><span className={t.status === 'done' ? 'struck' : ''}>{t.title}</span></div>)}
    {habits.map((h) => <div key={h.id} className="row ag"><button className={`chk ${isDone(h, L[h.id]) ? 'on' : ''}`} onClick={() => tickH(h)} aria-label="Toggle done"><Tick /></button><span className={isDone(h, L[h.id]) ? 'struck' : ''}>{h.name}</span></div>)}
    {foot()}</>
}

function Gratitude({ today, foot }) {
  const [v, setV] = useState('')
  return <><h3>One thing you're grateful for</h3>
    <textarea rows="2" placeholder="Something small counts" value={v} onChange={(e) => setV(e.target.value)} />
    {foot(async () => { if (v.trim()) await db.from('gratitude_entries').insert({ body: v.trim(), log_date: today }) })}</>
}

function Journal({ today, entry, foot }) {
  const [hl, setHl] = useState(entry?.highlight || ''), [rate, setRate] = useState(entry?.rating || 0), [text, setText] = useState(entry?.journal || ''), [pi, setPi] = useState(null)
  return <><h3>Write about your day</h3>
    <input placeholder="Highlight of the day (one line)" value={hl} onChange={(e) => setHl(e.target.value)} />
    <div className="row"><span className="meta">Rate the day</span>{[1, 2, 3, 4, 5].map((n) => <button key={n} className={rate === n ? 'chip on' : 'chip'} onClick={() => setRate(rate === n ? 0 : n)}>{n}</button>)}</div>
    <textarea rows="6" placeholder={pi === null ? 'Whatever is on your mind…' : PROMPTS[pi]} value={text} onChange={(e) => setText(e.target.value)} />
    <button className="link" onClick={() => setPi(pi === null ? 0 : (pi + 1) % PROMPTS.length)}>{pi === null ? 'Need a prompt?' : 'Another prompt'}</button>
    {foot(async () => { await saveEntry(today, { highlight: hl.trim() || null, rating: rate || null, journal: text.trim() || null }) })}</>
}

function Tomorrow({ today, foot }) {
  const tomorrow = addDays(today, 1)
  const [tasks, setTasks] = useState([]), [pick, setPick] = useState([])
  useEffect(() => { (async () => {
    const [t, e] = await Promise.all([db.from('tasks').select('id,title,due_date').is('parent_id', null).in('status', ['todo', 'in_progress']), getEntry(tomorrow)])
    setTasks((t.data || []).sort((a, b) => (a.due_date === tomorrow ? 0 : 1) - (b.due_date === tomorrow ? 0 : 1) || (a.due_date || '9').localeCompare(b.due_date || '9')))
    setPick(e?.top3 || [])
  })() }, [])
  const flip = (id) => setPick(pick.includes(id) ? pick.filter((x) => x !== id) : pick.length < 3 ? [...pick, id] : pick)
  return <><h3>Tomorrow's top 3</h3><small className="meta">{pick.length} of 3 chosen</small>
    {tasks.length === 0 && <p className="empty">No open tasks. Add some from the Tasks section.</p>}
    <div className="pickl">{tasks.map((t) => <label key={t.id} className="sub"><input type="checkbox" checked={pick.includes(t.id)} onChange={() => flip(t.id)} /><span>{t.title}</span>{t.due_date === tomorrow && <small className="meta">due tomorrow</small>}</label>)}</div>
    {foot(async () => { await saveEntry(tomorrow, { top3: pick }) })}</>
}
