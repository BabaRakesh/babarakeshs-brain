import { useEffect, useRef, useState } from 'react'
import Sheet from '../../components/Sheet'
import Icon from '../../components/Icon'
import EditSheet from '../../components/EditSheet'
import { DayCard, saveEntry } from '../rhythm/Rhythm'
import { QuoteBlock } from '../quotes/quoteKit'
import Hero, { PaperNote } from './Hero'
import { ReflectionPrompt } from '../insights/Reflection'
import { supabase as db } from '../../supabase'
import { fmt, nextDate } from '../../lib/dates'
import { addDays, weekStart, scheduled, isDone } from '../../lib/habitStats'
import { COLOR } from '../mood/wheel'

let lastTry = 0
const CID = import.meta.env.VITE_GOOGLE_CLIENT_ID
const SCOPE = 'https://www.googleapis.com/auth/calendar.events'
const MON = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const DOT = { event: '#5b8def', task: 'var(--accent)', habit: 'var(--mint)', meal: 'var(--tang)', money: '#f4b740', mood: 'var(--q1)' }
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
const d0 = (s) => new Date(s + 'T00:00:00')
const span = (a, b) => { const o = []; for (let d = a; d <= b; d = addDays(d, 1)) o.push(d); return o }
const nextRec = (d, r) => {
  if (r.freq === 'weekly') return addDays(d, 7)
  const [y, m] = d.split('-').map(Number)
  return fmt(new Date(y, m, Math.min(r.dom || 1, new Date(y, m + 1, 0).getDate())))
}
const addMonths = (s, k) => {
  const d = d0(s), t = new Date(d.getFullYear(), d.getMonth() + k, 1)
  return fmt(new Date(t.getFullYear(), t.getMonth(), Math.min(d.getDate(), new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())))
}
const time = (e) => (e.start?.dateTime ? new Date(e.start.dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'All day')
const Tick = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>

export default function Planner() {
  const today = fmt(new Date())
  const [view, setView] = useState('week'), [sel, setSel] = useState(today)
  const [D, setD] = useState({ tasks: [], overdue: [], habits: [], hl: [], plans: [], tx: [], recs: [], moods: [], grat: [], entries: [] })
  const [events, setEvents] = useState([]), [gmsg, setGmsg] = useState('')
  const [tok, setTok] = useState(() => { try { const t = JSON.parse(localStorage.getItem('gtok') || 'null'); return t && t.exp > Date.now() ? t : null } catch { return null } })
  const [ver, setVer] = useState(0), sw = useRef(null)
  const [edJ, setEdJ] = useState(false), [qSaved, setQSaved] = useState('')
  const [addTab, setAddTab] = useState('Task')
  const [af, setAf] = useState({ title: '', quadrant: 2, allDay: false, start: '09:00', end: '10:00', meal: 'lunch', kcal: '' })

  const range = view === 'day' ? [sel, sel] : view === 'week' ? [weekStart(sel), addDays(weekStart(sel), 6)]
    : [weekStart(sel.slice(0, 7) + '-01'), addDays(weekStart(fmt(new Date(+sel.slice(0, 4), +sel.slice(5, 7), 0))), 6)]
  const [from, to] = range

  const loadAll = async () => {
    const r = await Promise.all([
      db.from('tasks').select('*').is('parent_id', null).gte('due_date', from).lte('due_date', to),
      db.from('tasks').select('*').is('parent_id', null).lt('due_date', today).in('status', ['todo', 'in_progress']),
      db.from('habits').select('*').eq('archived', false).order('created_at'),
      db.from('habit_logs').select('*').gte('log_date', from).lte('log_date', to),
      db.from('meal_plans').select('*').gte('plan_date', from).lte('plan_date', to),
      db.from('transactions').select('*').gte('txn_date', from).lte('txn_date', to).or('recurring_id.not.is.null,kind.in.(transfer,saving)'),
      db.from('recurring').select('*').eq('active', true),
      db.from('mood_logs').select('*').gte('log_date', from).lte('log_date', to).order('logged_at'),
      db.from('gratitude_entries').select('*').gte('log_date', from).lte('log_date', to).order('logged_at'),
      db.from('daily_entries').select('*').gte('entry_date', from).lte('entry_date', to),
    ])
    const [tasks, overdue, habits, hl, plans, tx, recs, moods, grat, entries] = r.map((x) => x.data || [])
    setD({ tasks, overdue, habits, hl, plans, tx, recs, moods, grat, entries }); setVer((v) => v + 1)
  }
  const loadEvents = async () => {
    if (!tok) return setEvents([])
    const q = `singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${encodeURIComponent(d0(from).toISOString())}&timeMax=${encodeURIComponent(d0(addDays(to, 1)).toISOString())}`
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, { headers: { Authorization: `Bearer ${tok.token}` } })
    const j = await res.json()
    if (res.status === 401) { localStorage.removeItem('gtok'); setTok(null); if (Date.now() - lastTry > 20000) { lastTry = Date.now(); if (await fetchToken()) return } setGmsg('Google connection expired. Tap connect to refresh it.'); return }
    if (!res.ok) { setGmsg(`Google Calendar said: ${j.error?.message || res.status}`); return }
    setGmsg(''); setEvents(j.items || [])
  }
  useEffect(() => { loadAll() }, [from, to])
  useEffect(() => { loadEvents() }, [from, to, tok])

  const [email, setEmail] = useState(''), [wasOn, setWasOn] = useState(() => localStorage.getItem('gcal_ok') === '1'), [trying, setTrying] = useState(true)
  useEffect(() => { db.auth.getUser().then(({ data }) => setEmail(data.user?.email || '')) }, [])
  const connect = () => {
    const g = window.google?.accounts?.oauth2
    if (!g) return setGmsg('Google sign-in is still loading. Try again in a moment.')
    g.initTokenClient({ client_id: CID, scope: SCOPE, hint: email || undefined, callback: (r) => {
      if (!r.access_token) return setGmsg('Google did not give access.')
      const t = { token: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }
      localStorage.setItem('gtok', JSON.stringify(t)); localStorage.setItem('gcal_ok', '1'); setWasOn(true); setTok(t); setGmsg('')
    } }).requestAccessToken()
  }
  const disconnect = () => { localStorage.removeItem('gtok'); localStorage.removeItem('gcal_ok'); setWasOn(false); setTok(null); setEvents([]); setGmsg('') }
  // Permanent connection: ask the Supabase function for a fresh Google access token (no pop-up, no tap)
  const fetchToken = async () => {
    try {
      const { data } = await db.functions.invoke('gcal-token', { body: { action: 'token' } })
      if (data?.access_token) {
        const t = { token: data.access_token, exp: Date.now() + (data.expires_in - 60) * 1000 }
        localStorage.setItem('gtok', JSON.stringify(t)); localStorage.setItem('gcal_ok', '1'); setWasOn(true); setTok(t); setGmsg('')
        return true
      }
    } catch { /* function not set up yet: fall back to the manual connect button */ }
    return false
  }
  useEffect(() => { fetchToken().finally(() => setTrying(false)) }, [])
  useEffect(() => { if (!tok) return; const id = setTimeout(fetchToken, Math.max(tok.exp - Date.now(), 5000)); return () => clearTimeout(id) }, [tok])
  // Already approved once but the hour is up: refresh quietly on your first tap (browsers need a tap to open Google's pop-up)
  useEffect(() => {
    if (!CID || tok || !wasOn || trying) return
    const go = () => { document.removeEventListener('pointerup', go); connect() }
    document.addEventListener('pointerup', go)
    return () => document.removeEventListener('pointerup', go)
  }, [tok, wasOn, email, trying])

  const L = Object.fromEntries(D.hl.map((x) => [x.habit_id + '|' + x.log_date, x]))
  const evBy = {}
  events.forEach((e) => {
    const s = e.start?.date || fmt(new Date(e.start?.dateTime)), en = e.start?.date ? addDays(e.end.date, -1) : s
    for (let d = s < from ? from : s; d <= en && d <= to; d = addDays(d, 1)) (evBy[d] ||= []).push(e)
  })
  const projected = []
  D.recs.forEach((r) => { let d = r.next_date, n = 0; while (d <= to && n++ < 60) { if (d >= from) projected.push({ date: d, r }); d = nextRec(d, r) } })
  const days = span(from, to)
  const dots = {}
  const mark = (d, k) => d && (dots[d] ||= new Set()).add(k)
  Object.entries(evBy).forEach(([d, es]) => es.some((e) => e.start.dateTime) && mark(d, 'event'))
  D.tasks.forEach((t) => mark(t.due_date, 'task'))
  D.plans.forEach((p) => mark(p.plan_date, 'meal'))
  D.tx.forEach((t) => mark(t.txn_date, 'money')); projected.forEach((p) => mark(p.date, 'money'))
  D.moods.forEach((m) => mark(m.log_date, 'mood')); D.grat.forEach((g) => mark(g.log_date, 'mood')); D.entries.forEach((e) => mark(e.entry_date, 'mood'))
  days.forEach((d) => { if (D.habits.some((h) => scheduled(h, d))) mark(d, 'habit') })

  const tickTask = async (t) => {
    const done = t.status === 'done'
    await db.from('tasks').update({ status: done ? 'todo' : 'done', completed_at: done ? null : new Date().toISOString() }).eq('id', t.id)
    if (!done && t.repeat && t.due_date) { const { id, created_at, completed_at, ...rest } = t; await db.from('tasks').insert({ ...rest, status: 'todo', due_date: nextDate(t.due_date, t.repeat) }) }
    loadAll()
  }
  const tickHabit = async (h) => {
    if (isDone(h, L[h.id + '|' + sel])) await db.from('habit_logs').delete().eq('habit_id', h.id).eq('log_date', sel)
    else await db.from('habit_logs').upsert({ habit_id: h.id, log_date: sel, count: h.kind === 'count' ? h.target_count : 1, status: 'done' }, { onConflict: 'habit_id,log_date' })
    loadAll()
  }
  const createEvent = async (title) => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const body = af.allDay ? { summary: title, start: { date: sel }, end: { date: addDays(sel, 1) } }
      : { summary: title, start: { dateTime: `${sel}T${af.start}:00`, timeZone: tz }, end: { dateTime: `${sel}T${af.end}:00`, timeZone: tz } }
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', { method: 'POST', headers: { Authorization: `Bearer ${tok.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) { const j = await res.json(); setGmsg(`Could not create the event: ${j.error?.message || res.status}`) } else loadEvents()
  }
  const submitAdd = async (e) => {
    e.preventDefault()
    const title = af.title.trim()
    if (!title) return
    if (addTab === 'Task') await db.from('tasks').insert({ title, quadrant: +af.quadrant, due_date: sel })
    else if (addTab === 'Meal') await db.from('meal_plans').insert({ plan_date: sel, meal: af.meal, name: title, qty: 1, serving_label: '1 serving', kcal: +af.kcal || 0 })
    else await createEvent(title)
    setAf({ ...af, title: '', kcal: '' }); loadAll()
  }

  const step = (k) => setSel(view === 'day' ? addDays(sel, k) : view === 'week' ? addDays(sel, 7 * k) : addMonths(sel, k))
  const label = view === 'month' ? d0(sel).toLocaleDateString('en', { month: 'long', year: 'numeric' })
    : view === 'week' ? `Week of ${d0(from).toLocaleDateString('en', { day: 'numeric', month: 'short' })}` : d0(sel).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' })

  // swipe left/right to move between days, weeks and months
  const swStart = (e) => { sw.current = e.target.closest?.('.scrim,.reader,.sheet,.celebrate-ov,.scroll') ? null : [e.touches[0].clientX, e.touches[0].clientY] }
  const swEnd = (e) => { const s = sw.current; sw.current = null; if (!s) return; const dx = e.changedTouches[0].clientX - s[0], dy = e.changedTouches[0].clientY - s[1]; if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1) }
  const ev = (evBy[sel] || []).slice().sort((a, b) => (a.start.dateTime ? 1 : 0) - (b.start.dateTime ? 1 : 0) || (a.start.dateTime || '').localeCompare(b.start.dateTime || ''))
  const tasks = [...(sel === today ? D.overdue : []), ...D.tasks.filter((t) => t.due_date === sel && t.status !== 'skipped')]
  const habits = D.habits.filter((h) => scheduled(h, sel) || h.schedule.type === 'weekly')
  const meals = D.plans.filter((p) => p.plan_date === sel)
  const money = [...D.tx.filter((t) => t.txn_date === sel).map((t) => ({ k: t.id, text: `${t.note || t.kind}`, amt: t.amount })), ...projected.filter((p) => p.date === sel).map((p) => ({ k: p.r.id + p.date, text: `${p.r.note || 'Recurring'} (due)`, amt: p.r.amount }))]
  const moods = D.moods.filter((m) => m.log_date === sel), grat = D.grat.filter((g) => g.log_date === sel)
  const entry = D.entries.find((e) => e.entry_date === sel)
  const empty = !entry && !ev.length && !tasks.length && !habits.length && !meals.length && !money.length && !moods.length && !grat.length

  const ICONS = { event: 'calendar', task: 'tasks', habit: 'repeat', meal: 'utensils', money: 'wallet', mood: 'smile', journal: 'pen' }
  const Sec = ({ title, n, type, children }) => n > 0 && <><h3 className="part sec-h"><Icon name={ICONS[type]} size={14} /> {title}</h3><div className={`card agenda t-${type}`}>{children}</div></>
  const af_ = (k) => (e) => setAf({ ...af, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  return (
    <section onTouchStart={swStart} onTouchEnd={swEnd}>
      <header className="bar"><h2>Planner</h2>
        <div className="seg">{['day', 'week', 'month'].map((v) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div></header>
      <div className="bar"><button className="chip" onClick={() => step(-1)}>‹</button>
        <span className="row"><strong>{label}</strong>{sel !== today && <button className="chip" onClick={() => setSel(today)}>Today</button>}</span>
        <button className="chip" onClick={() => step(1)}>›</button></div>

      <Hero today={today} ver={ver}><DayCard today={today} events={evBy[today] || []} onChange={loadAll} /></Hero>
      <ReflectionPrompt today={today} />
      <QuoteBlock today={today} />
      {view !== 'day' && <Cal days={days} sel={sel} setSel={setSel} today={today} view={view} events={events} evBy={evBy} dots={dots} />}

      {!CID ? <div className="card meta">Google Calendar isn't set up yet. Add your Google client ID to connect it (see the setup steps).</div>
        : !tok && !trying && <div className="card row between"><span className="meta">{wasOn ? 'Google Calendar needs a quick refresh. Tap anywhere, or tap Reconnect.' : 'See your Google Calendar events here.'}</span><span className="row"><button className="chip on" onClick={connect}>{wasOn ? 'Reconnect' : 'Connect Google Calendar'}</button>{wasOn && <button className="link" onClick={disconnect}>Turn off</button>}</span></div>}
      {gmsg && <p className="late">{gmsg}</p>}

      <h3 className="part">{d0(sel).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}{sel === today ? ' (today)' : ''}</h3>
      {empty && <p className="empty">Nothing planned. Tap + to add something.</p>}
      <Sec title="Calendar events" type="event" n={ev.length}>{ev.map((e) => <div key={e.id} className="row"><i className="dotx" style={{ background: DOT.event }} /><span>{e.summary || '(no title)'}</span><small className="meta">{time(e)}</small></div>)}</Sec>
      <Sec title="Tasks" type="task" n={tasks.length}>{tasks.map((t) => <div key={t.id} className="row ag">
        <button className={`chk ${t.status === 'done' ? 'on' : ''}`} onClick={() => tickTask(t)} aria-label="Toggle done"><Tick /></button>
        <span className={t.status === 'done' ? 'struck' : ''}>{t.title}</span>{t.due_date < today && t.status !== 'done' && <small className="late">overdue</small>}</div>)}</Sec>
      <Sec title="Habits" type="habit" n={habits.length}>{habits.map((h) => { const l = L[h.id + '|' + sel]; return <div key={h.id} className="row ag">
        <button className={`chk ${isDone(h, l) ? 'on' : ''}`} onClick={() => tickHabit(h)} aria-label="Toggle done"><Tick /></button>
        <span className={isDone(h, l) ? 'struck' : ''}>{h.name}</span>{h.kind === 'count' && <small className="meta">{l?.count || 0}/{h.target_count}</small>}</div> })}</Sec>
      <Sec title="Planned meals" type="meal" n={meals.length}>{meals.map((p) => <div key={p.id} className="row between"><span><i className="dotx" style={{ background: DOT.meal }} /> {p.meal}: {p.name}</span><small className="meta">{Math.round(p.kcal)} kcal{p.done ? ' · logged' : ''}</small></div>)}</Sec>
      <Sec title="Money" type="money" n={money.length}>{money.map((m) => <div key={m.k} className="row between"><span><i className="dotx" style={{ background: DOT.money }} /> {m.text}</span><b>{inr(m.amt)}</b></div>)}</Sec>
      <Sec title="Mood and gratitude" type="mood" n={moods.length + grat.length}>
        {moods.map((m) => <div key={m.id} className="row"><i className="dotx" style={{ background: COLOR[m.core] }} /><span>{[m.core, m.secondary, m.tertiary].filter(Boolean).join(' › ')}</span></div>)}
        {grat.map((g) => <div key={g.id} className="row"><span className="meta"><Icon name="heart" size={14} /> {g.body}</span></div>)}</Sec>

      <Sec title="Journal" type="journal" n={entry && (entry.intention || entry.highlight || entry.rating) ? 1 : 0}>
        {entry?.intention && <span className="meta">Intention: {entry.intention}</span>}
        {entry?.highlight && <span className="row"><strong>{entry.highlight}</strong><button className="link" onClick={async () => { await db.from('quotes').insert({ text: entry.highlight, source: 'My journal' }); setQSaved(sel) }}>{qSaved === sel ? 'Saved' : 'Save as quote'}</button></span>}
        {entry?.rating && <small className="meta">Day rated {entry.rating} of 5</small>}
        </Sec>
      <PaperNote key={sel} date={sel} entry={entry} />
      <button className="link" onClick={() => setEdJ(true)}>Edit highlight and rating</button>
      {edJ && <EditSheet title="Journal" onClose={() => setEdJ(false)}
        initial={{ intention: entry?.intention || '', highlight: entry?.highlight || '', rating: entry?.rating || '', journal: entry?.journal || '' }}
        fields={[{ k: 'intention', label: 'Intention' }, { k: 'highlight', label: 'Highlight of the day' },
          { k: 'rating', label: 'Rate the day', type: 'select', options: [['', '(none)'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']] },
          { k: 'journal', label: 'Journal', type: 'textarea' }]}
        onSave={async (v) => { await saveEntry(sel, { intention: v.intention.trim() || null, highlight: v.highlight.trim() || null, rating: v.rating ? +v.rating : null, journal: v.journal.trim() || null }); loadAll() }} />}
      <Sheet label="Add to this day">
        <div className="seg">{['Task', 'Event', 'Meal'].map((t) => <button key={t} type="button" className={addTab === t ? 'on' : ''} onClick={() => setAddTab(t)}>{t}</button>)}</div>
        <small className="meta">For {d0(sel).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}</small>
        {addTab === 'Event' && !tok ? <p className="meta">Connect Google Calendar first, then you can add events here.</p> : (
          <form className="card form" onSubmit={submitAdd}>
            <input placeholder={addTab === 'Task' ? 'What needs doing?' : addTab === 'Meal' ? 'What are you eating?' : 'Event title'} value={af.title} onChange={af_('title')} />
            {addTab === 'Task' && <select value={af.quadrant} onChange={af_('quadrant')}><option value="1">Urgent, important</option><option value="2">Not urgent, important</option><option value="3">Urgent, not important</option><option value="4">Not urgent, not important</option></select>}
            {addTab === 'Meal' && <div className="row"><select value={af.meal} onChange={af_('meal')}>{['breakfast', 'lunch', 'dinner', 'snack'].map((m) => <option key={m}>{m}</option>)}</select>
              <input type="number" placeholder="kcal (optional)" value={af.kcal} onChange={af_('kcal')} /></div>}
            {addTab === 'Event' && <><label className="row"><input type="checkbox" checked={af.allDay} onChange={af_('allDay')} /> All day</label>
              {!af.allDay && <div className="row"><input type="time" value={af.start} onChange={af_('start')} /><input type="time" value={af.end} onChange={af_('end')} /></div>}</>}
            <button className="primary">Add {addTab.toLowerCase()}</button>
          </form>)}
      </Sheet>
    </section>
  )
}

// Month/week grid. All-day and multi-day events run across the days as bars, like Google Calendar.
export function Cal({ days, sel, setSel, today, view, events, evBy, dots }) {
  const weeks = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))
  const out = (d) => view === 'month' && d.slice(0, 7) !== sel.slice(0, 7)
  return (
    <div className="cal">
      <div className="cal-head">{MON.map((d) => <small key={d}>{d}</small>)}</div>
      {weeks.map((week) => {
        const ws = week[0], we = week[6]
        const segs = events.filter((e) => e.start?.date).map((e) => ({ e, s: e.start.date, en: addDays(e.end.date, -1) }))
          .filter((x) => x.s <= we && x.en >= ws)
          .map((x) => ({ title: x.e.summary || '(no title)', c0: x.s < ws ? 0 : week.indexOf(x.s), c1: x.en > we ? 6 : week.indexOf(x.en), l: x.s < ws, r: x.en > we }))
          .sort((a, b) => a.c0 - b.c0 || (b.c1 - b.c0) - (a.c1 - a.c0))
        const ends = []
        segs.forEach((g) => { let l = 0; while (ends[l] !== undefined && ends[l] >= g.c0) l++; ends[l] = g.c1; g.lane = l })
        const n = Math.min(3, ends.length)
        const more = week.map(() => 0)
        segs.filter((g) => g.lane >= 3).forEach((g) => { for (let c = g.c0; c <= g.c1; c++) more[c]++ })
        return (
          <div key={ws} className="wk">
            <div className="wk-hit">{week.map((d) => <button key={d} className={`${d === sel ? 'sel' : ''} ${out(d) ? 'out' : ''}`} onClick={() => setSel(d)} aria-label={d} />)}</div>
            <div className="wk-body" style={{ '--n': n }}>
              {week.map((d, i) => <span key={d} className={`wk-num ${d === today ? 'today' : ''} ${out(d) ? 'dim' : ''}`} style={{ gridColumn: i + 1, gridRow: 1 }}><b>{+d.slice(8)}</b></span>)}
              {segs.filter((g) => g.lane < 3).map((g, i) => <span key={i} className={`wk-bar ${g.l ? 'cl' : ''} ${g.r ? 'cr' : ''}`} style={{ gridColumn: `${g.c0 + 1} / ${g.c1 + 2}`, gridRow: g.lane + 2 }}>{g.title}</span>)}
              {week.map((d, i) => <div key={d} className="wk-timed" style={{ gridColumn: i + 1, gridRow: `${n + 2} / span 2` }}>
                {(evBy[d] || []).filter((e) => e.start.dateTime).sort((x, y) => x.start.dateTime.localeCompare(y.start.dateTime)).slice(0, 2).map((e) => <span key={e.id}><i />{e.summary}</span>)}</div>)}
              {week.map((d, i) => <span key={d} className="wk-dots" style={{ gridColumn: i + 1, gridRow: n + 4 }}>
                {[...(dots[d] || [])].map((k) => <i key={k} className={k === 'event' ? 'ev' : ''} style={{ background: DOT[k] }} />)}{more[i] > 0 && <small>+{more[i]}</small>}</span>)}
            </div>
          </div>
        )
      })}
    </div>
  )
}
