import { useEffect, useState } from 'react'
import Sheet from '../../components/Sheet'
import { supabase as db } from '../../supabase'
import { fmt, nextDate } from '../../lib/dates'

const QUAD = {
  1: 'Urgent, important',
  2: 'Not urgent, important',
  3: 'Urgent, not important',
  4: 'Not urgent, not important',
}
const STATUS = { todo: 'To do', in_progress: 'In progress', done: 'Done', skipped: 'Skipped' }
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const blank = { goal_id: '', title: '', notes: '', quadrant: 2, due_date: '', effort_min: '', tagName: '', rtype: '', n: 2, days: [] }

export default function Tasks() {
  const [tasks, setTasks] = useState([])
  const [tags, setTags] = useState([])
  const [goals, setGoals] = useState([])
  const [view, setView] = useState('list')
  const [filter, setFilter] = useState('')
  const [form, setForm] = useState(blank)
  const today = fmt(new Date())

  const load = async () => {
    const [t, g, gl] = await Promise.all([
      db.from('tasks').select('*').order('created_at'),
      db.from('tags').select('*').order('name'),
      db.from('goals').select('id,name').order('name'),
    ])
    setTasks(t.data || [])
    setTags(g.data || [])
    setGoals(gl.data || [])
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
    load()
  }
  const addSub = async (parent, title) => {
    await db.from('tasks').insert({ title, parent_id: parent.id, quadrant: parent.quadrant, tag_id: parent.tag_id, goal_id: parent.goal_id })
    load()
  }
  const remove = async (id) => { await db.from('tasks').delete().eq('id', id); load() }

  let shown = tasks.filter((t) => !t.parent_id && (!filter || t.tag_id === filter))
  if (view === 'today')
    shown = shown.filter((t) => t.due_date && t.due_date <= today && !['done', 'skipped'].includes(t.status))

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

      {shown.length === 0 && <p className="empty">{view === 'today' ? 'Nothing due today. Add a task with today\u2019s date.' : 'No tasks yet. Add your first one above.'}</p>}
      {shown.map((t) => (
        <Task key={t.id} t={t} goal={goals.find((g) => g.id === t.goal_id)} tag={tags.find((g) => g.id === t.tag_id)} subs={tasks.filter((s) => s.parent_id === t.id)}
          today={today} setStatus={setStatus} addSub={addSub} remove={remove} />
      ))}
    </section>
  )
}

function Task({ t, goal, tag, subs, today, setStatus, addSub, remove }) {
  const [sub, setSub] = useState('')
  const doneSubs = subs.filter((s) => s.status === 'done').length
  const overdue = t.due_date && t.due_date < today && !['done', 'skipped'].includes(t.status)
  return (
    <article className={`card task ${t.status}`}>
      <div className="row between">
        <strong>{t.title}</strong>
        <select value={t.status} onChange={(e) => setStatus(t, e.target.value)}>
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
          <span>{s.title}</span>
          <button className="x" onClick={() => remove(s.id)} aria-label="Delete sub-task">×</button>
        </label>
      ))}
      <div className="row">
        <input className="grow" placeholder="Add a sub-task and press Enter" value={sub} onChange={(e) => setSub(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && sub.trim()) { addSub(t, sub.trim()); setSub('') } }} />
        <button className="link" onClick={() => window.confirm('Delete this task and its sub-tasks?') && remove(t.id)}>Delete</button>
      </div>
    </article>
  )
}
