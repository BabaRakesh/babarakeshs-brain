import { useEffect, useState } from 'react'
import Sheet from '../../components/Sheet'
import EditSheet from '../../components/EditSheet'
import { supabase as db } from '../../supabase'
import { fmt, nextDate } from '../../lib/dates'
import { Wheel } from '../mood/Mood'
import { WHEEL, COLOR } from '../mood/wheel'

const QUAD = {
  1: 'Urgent, important',
  2: 'Not urgent, important',
  3: 'Urgent, not important',
  4: 'Not urgent, not important',
}
const STATUS = { todo: 'To do', in_progress: 'In progress', done: 'Done', skipped: 'Skipped' }
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const blank = { goal_id: '', title: '', notes: '', quadrant: 2, due_date: '', effort_min: '', tagName: '', rtype: '', n: 2, days: [] }
const Tick = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>

export default function Tasks() {
  const [tasks, setTasks] = useState([])
  const [tags, setTags] = useState([])
  const [goals, setGoals] = useState([])
  const [moods, setMoods] = useState({})
  const [view, setView] = useState('list')
  const [filter, setFilter] = useState('')
  const [form, setForm] = useState(blank)
  const [cel, setCel] = useState([])        // ids playing the completion animation
  const [ed, setEd] = useState(null)        // task being edited
  const [prompt, setPrompt] = useState(null) // task to ask "how did that feel?" about
  const [more, setMore] = useState(false), [wp, setWp] = useState({})
  const today = fmt(new Date())

  const load = async () => {
    const [t, g, gl, m] = await Promise.all([
      db.from('tasks').select('*').order('created_at'),
      db.from('tags').select('*').order('name'),
      db.from('goals').select('id,name').order('name'),
      db.from('mood_logs').select('task_id,core,secondary').not('task_id', 'is', null),
    ])
    setTasks(t.data || [])
    setTags(g.data || [])
    setGoals(gl.data || [])
    setMoods(Object.fromEntries((m.data || []).map((x) => [x.task_id, x])))
  }
  useEffect(() => { load() }, [])

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const add = async (e) => {
    e.preventDefault()
    if (!form.title.trim()) return
    let tag_id = null
    const name = form.tagName.trim()
    if (name) {
      let tag = tags.find((t) => t.name.toLowerCase() === name.toLowerCase())
      if (!tag) tag = (await db.from('tags').insert({ name }).select().single()).data
      tag_id = tag?.id ?? null
    }
    const repeat =
      form.rtype === 'days' ? { type: 'days', n: Math.max(1, +form.n) }
      : form.rtype === 'weekdays' && form.days.length ? { type: 'weekdays', days: form.days }
      : null
    await db.from('tasks').insert({
      title: form.title.trim(), notes: form.notes || null, quadrant: +form.quadrant,
      due_date: form.due_date || null, effort_min: form.effort_min ? +form.effort_min : null,
      tag_id, goal_id: form.goal_id || null, repeat: repeat && form.due_date ? repeat : null,
    })
    setForm(blank)
    load()
  }

  const setStatus = async (t, status) => {
    await db.from('tasks').update({ status, completed_at: status === 'done' ? new Date().toISOString() : null }).eq('id', t.id)
    // repeating task: create the next occurrence when completed
    if (status === 'done' && t.repeat && t.due_date) {
      const { id, created_at, completed_at, ...rest } = t
      await db.from('tasks').insert({ ...rest, status: 'todo', due_date: nextDate(t.due_date, t.repeat) })
    }
    await load()
  }
  // pop + check + strike + sparkles, then the task slides into Completed
  const complete = async (t) => {
    setCel((c) => [...c, t.id])
    await setStatus(t, 'done')
    setTimeout(() => {
      setCel((c) => c.filter((x) => x !== t.id))
      if (!t.parent_id) { setWp({}); setMore(false); setPrompt(t) }
    }, 1000)
  }
  const toggle = (t) => (t.status === 'done' ? setStatus(t, 'todo') : complete(t))
  const pickStatus = (t, s) => (s === 'done' ? complete(t) : setStatus(t, s))
  const addSub = async (parent, title) => {
    await db.from('tasks').insert({ title, parent_id: parent.id, quadrant: parent.quadrant, tag_id: parent.tag_id, goal_id: parent.goal_id })
    load()
  }
  const remove = async (id) => { await db.from('tasks').delete().eq('id', id); load() }
  const saveMood = async (p, t) => {
    if (p.core) await db.from('mood_logs').insert({ log_date: today, core: p.core, secondary: p.sec || null, tertiary: p.ter || null, note: `After finishing: ${t.title}`, task_id: t.id })
    setPrompt(null)
    load()
  }

  const tops = tasks.filter((t) => !t.parent_id && (!filter || t.tag_id === filter))
  let shown = tops.filter((t) => !['done', 'skipped'].includes(t.status) || cel.includes(t.id))
  if (view === 'today') shown = shown.filter((t) => cel.includes(t.id) || (t.due_date && t.due_date <= today))
  const done = tops.filter((t) => t.status === 'done' && !cel.includes(t.id))
    .sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
  const skipped = tops.filter((t) => t.status === 'skipped')
  const groups = {}
  done.forEach((t) => { (groups[t.completed_at ? fmt(new Date(t.completed_at)) : 'Earlier'] ||= []).push(t) })
  const yest = fmt(new Date(Date.now() - 864e5))
  const mini = (t) => (
    <div key={t.id} className="row between mini">
      <span className="row">
        <button className={`chk ${t.status === 'done' ? 'on' : ''}`} onClick={() => setStatus(t, 'todo')} aria-label="Mark as not done"><Tick /></button>
        <span className={t.status === 'done' ? 'struck' : ''}>{t.title}</span>
        {tags.find((g) => g.id === t.tag_id) && <span className="chip">{tags.find((g) => g.id === t.tag_id).name}</span>}
        {moods[t.id] && <span className="dot" style={{ background: COLOR[moods[t.id].core] }} title={moods[t.id].secondary || moods[t.id].core} />}
      </span>
      <span className="row"><button className="link" onClick={() => setEd(t)}>Edit</button>
        <button className="link" onClick={() => window.confirm('Delete this task?') && remove(t.id)}>Delete</button></span>
    </div>
  )

  return (
    <section>
      <header className="bar">
        <h2>{view === 'today' ? 'Today' : 'All tasks'}</h2>
        <div className="seg">
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
          <button className={view === 'today' ? 'on' : ''} onClick={() => setView('today')}>Today</button>
        </div>
      </header>

      <Sheet label="Add task"><form className="card form" onSubmit={add}>
        <input placeholder="What needs doing?" value={form.title} onChange={set('title')} />
        <div className="row">
          <select value={form.quadrant} onChange={set('quadrant')}>
            {Object.entries(QUAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input list="taglist" placeholder="Tag (type a new one)" value={form.tagName} onChange={set('tagName')} />
          <select value={form.goal_id} onChange={set('goal_id')}><option value="">No goal</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <datalist id="taglist">{tags.map((t) => <option key={t.id} value={t.name} />)}</datalist>
          <input type="date" value={form.due_date} onChange={set('due_date')} />
          <input type="number" min="1" placeholder="Effort (min)" value={form.effort_min} onChange={set('effort_min')} />
        </div>
        <div className="row">
          <select value={form.rtype} onChange={set('rtype')}>
            <option value="">Doesn't repeat</option>
            <option value="days">Every N days</option>
            <option value="weekdays">On weekdays</option>
          </select>
          {form.rtype === 'days' && <input type="number" min="1" value={form.n} onChange={set('n')} />}
          {form.rtype === 'weekdays' && DAYS.map((d, i) => (
            <button type="button" key={d} className={form.days.includes(i) ? 'chip on' : 'chip'}
              onClick={() => setForm({ ...form, days: form.days.includes(i) ? form.days.filter((x) => x !== i) : [...form.days, i] })}>{d}</button>
          ))}
          {form.rtype && !form.due_date && <small>Repeats need a due date</small>}
        </div>
        <textarea placeholder="Notes (optional)" rows="2" value={form.notes} onChange={set('notes')} />
        <button className="primary">Add task</button>
      </form></Sheet>

      <div className="row tagbar">
        <button className={!filter ? 'chip on' : 'chip'} onClick={() => setFilter('')}>All tags</button>
        {tags.map((t) => (
          <button key={t.id} className={filter === t.id ? 'chip on' : 'chip'} onClick={() => setFilter(t.id)}>{t.name}</button>
        ))}
      </div>

      {shown.length === 0 && <p className="empty">{view === 'today' ? 'Nothing due today. Add a task with today\u2019s date.' : 'Nothing to do. Add a task with the + button.'}</p>}
      {shown.map((t) => (
        <Task key={t.id} t={t} celebrating={cel.includes(t.id)} tag={tags.find((g) => g.id === t.tag_id)} goal={goals.find((g) => g.id === t.goal_id)}
          subs={tasks.filter((s) => s.parent_id === t.id)} today={today} toggle={toggle} pickStatus={pickStatus}
          setStatus={setStatus} addSub={addSub} remove={remove} edit={() => setEd(t)} />
      ))}

      {view === 'list' && done.length > 0 && (
        <details className="card fold"><summary>Completed ({done.length})</summary>
          {Object.entries(groups).map(([d, ts]) => <div key={d}><h3 className="part">{d === today ? 'Today' : d === yest ? 'Yesterday' : d}</h3>{ts.map(mini)}</div>)}
        </details>
      )}
      {view === 'list' && skipped.length > 0 && (
        <details className="card fold"><summary>Skipped ({skipped.length})</summary>{skipped.map(mini)}</details>
      )}

      {ed && <EditSheet title="Edit task" onClose={() => setEd(null)}
        initial={{ title: ed.title, notes: ed.notes || '', quadrant: ed.quadrant, due_date: ed.due_date || '', effort_min: ed.effort_min || '', tag_id: ed.tag_id || '', goal_id: ed.goal_id || '' }}
        fields={[
          { k: 'title', label: 'Title' }, { k: 'notes', label: 'Notes', type: 'textarea' },
          { k: 'quadrant', label: 'Priority', type: 'select', options: Object.entries(QUAD) },
          { k: 'due_date', label: 'Due date', type: 'date' }, { k: 'effort_min', label: 'Effort (minutes)', type: 'number' },
          { k: 'tag_id', label: 'Tag', type: 'select', options: [['', 'No tag'], ...tags.map((g) => [g.id, g.name])] },
          { k: 'goal_id', label: 'Goal', type: 'select', options: [['', 'No goal'], ...goals.map((g) => [g.id, g.name])] },
        ]}
        onSave={async (v) => {
          await db.from('tasks').update({ title: v.title.trim() || ed.title, notes: v.notes || null, quadrant: +v.quadrant, due_date: v.due_date || null,
            effort_min: v.effort_min ? +v.effort_min : null, tag_id: v.tag_id || null, goal_id: v.goal_id || null }).eq('id', ed.id)
          load()
        }} />}

      {prompt && (
        <div className="scrim" onClick={() => setPrompt(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-bar"><strong>Done! How did that feel?</strong><button className="link" onClick={() => setPrompt(null)}>Skip</button></div>
            <small className="meta">{prompt.title}</small>
            {!more ? <>
              <div className="row">{Object.keys(WHEEL).map((c) => <button key={c} className="badge feel" style={{ background: COLOR[c] }} onClick={() => saveMood({ core: c }, prompt)}>{c}</button>)}</div>
              <button className="link" onClick={() => setMore(true)}>More detail</button></> : <>
              <Wheel p={wp} setP={setWp} />
              <strong className="pick">{wp.core ? [wp.core, wp.sec, wp.ter].filter(Boolean).join(' › ') : 'Tap a feeling'}</strong>
              <button className="primary" disabled={!wp.core} onClick={() => saveMood(wp, prompt)}>Save feeling</button></>}
          </div>
        </div>
      )}
    </section>
  )
}

function Task({ t, celebrating, tag, goal, subs, today, toggle, pickStatus, setStatus, addSub, remove, edit }) {
  const [sub, setSub] = useState('')
  const doneSubs = subs.filter((s) => s.status === 'done').length
  const overdue = t.due_date && t.due_date < today && !['done', 'skipped'].includes(t.status)
  return (
    <article className={`card task ${t.status} ${celebrating ? 'celebrate' : ''}`}>
      <div className="row between">
        <span className="row grow">
          <button className={`chk ${t.status === 'done' ? 'on' : ''}`} onClick={() => toggle(t)} aria-label={t.status === 'done' ? 'Mark as not done' : 'Mark as done'}>
            <Tick />{celebrating && [...Array(8)].map((_, i) => <i key={i} className="spark" style={{ '--a': `${i * 45}deg` }} />)}
          </button>
          <strong>{t.title}</strong>
        </span>
        <select value={t.status} onChange={(e) => pickStatus(t, e.target.value)}>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="row meta">
        <span className={`badge q${t.quadrant}`}>{QUAD[t.quadrant]}</span>
        {tag && <span className="chip">{tag.name}</span>}
        {goal && <span className="chip">Goal: {goal.name}</span>}
        {t.due_date && <span className={overdue ? 'late' : ''}>Due {t.due_date}</span>}
        {t.effort_min && <span>{t.effort_min} min</span>}
        {t.repeat && <span>Repeats</span>}
      </div>
      {t.notes && <p className="notes">{t.notes}</p>}
      {subs.length > 0 && <progress value={doneSubs} max={subs.length} title={`${doneSubs} of ${subs.length} done`} />}
      {subs.map((s) => (
        <label key={s.id} className="sub">
          <input type="checkbox" checked={s.status === 'done'} onChange={(e) => setStatus(s, e.target.checked ? 'done' : 'todo')} />
          <span className={s.status === 'done' ? 'struck' : ''}>{s.title}</span>
          <button className="x" onClick={() => remove(s.id)} aria-label="Delete sub-task">×</button>
        </label>
      ))}
      <div className="row">
        <input className="grow" placeholder="Add a sub-task and press Enter" value={sub} onChange={(e) => setSub(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && sub.trim()) { addSub(t, sub.trim()); setSub('') } }} />
        <button className="link" onClick={edit}>Edit</button>
        <button className="link" onClick={() => window.confirm('Delete this task and its sub-tasks?') && remove(t.id)}>Delete</button>
      </div>
    </article>
  )
}
