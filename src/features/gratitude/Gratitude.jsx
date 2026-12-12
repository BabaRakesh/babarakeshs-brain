import { useEffect, useState } from 'react'
import EditSheet from '../../components/EditSheet'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays } from '../../lib/habitStats'
import { COLOR } from '../mood/wheel'

const PROMPTS = [
  'Something small that made today easier',
  'A person you were glad to hear from or see',
  'Something your body did for you today',
  'Something that went better than you expected',
  'Something you usually take for granted',
  'A moment you want to remember',
]

export default function Gratitude() {
  const today = fmt(new Date())
  const [entries, setEntries] = useState([]), [moods, setMoods] = useState({})
  const [text, setText] = useState(''), [mood, setMood] = useState(''), [pi, setPi] = useState(null), [past, setPast] = useState(null)
  const [ed, setEd] = useState(null), [saved, setSaved] = useState([])

  const load = async () => {
    const [e, m] = await Promise.all([
      db.from('gratitude_entries').select('*').order('logged_at', { ascending: false }),
      db.from('mood_logs').select('id,log_date,logged_at,core,secondary').gte('log_date', addDays(today, -120)),
    ])
    const es = e.data || [], old = es.filter((x) => x.log_date < today)
    setEntries(es)
    setMoods(Object.fromEntries((m.data || []).map((x) => [x.id, x])))
    setPast((cur) => cur || (old.length ? old[Math.floor(Math.random() * old.length)] : null))
  }
  useEffect(() => { load() }, [])

  const add = async () => {
    if (!text.trim()) return
    await db.from('gratitude_entries').insert({ body: text.trim(), log_date: today, mood_log_id: mood || null })
    setText(''); setMood(''); setPi(null); load()
  }
  const todaysMoods = Object.values(moods).filter((m) => m.log_date === today).sort((a, b) => a.logged_at.localeCompare(b.logged_at))
  const days = {}
  entries.forEach((e) => (days[e.log_date] ||= []).push(e))

  return (
    <section>
      <header className="bar"><h2>Gratitude</h2></header>
      {past && <div className="card"><small className="meta">From {past.log_date}</small><p className="notes">{past.body}</p></div>}

      <div className="card form">
        <textarea rows="2" placeholder={pi === null ? 'One thing you\u2019re grateful for right now' : PROMPTS[pi]} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <button className="link" onClick={() => setPi(pi === null ? 0 : (pi + 1) % PROMPTS.length)}>{pi === null ? 'Need a prompt?' : 'Another prompt'}</button>
          {todaysMoods.length > 0 && <select value={mood} onChange={(e) => setMood(e.target.value)}>
            <option value="">Link to a mood (optional)</option>
            {todaysMoods.map((m) => <option key={m.id} value={m.id}>{new Date(m.logged_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {m.secondary || m.core}</option>)}
          </select>}
          <span className="grow" />
          <button className="primary" onClick={add}>Add</button>
        </div>
      </div>

      {entries.length === 0 && <p className="empty">Nothing yet. One line is enough.</p>}
      {Object.entries(days).map(([d, es]) => (
        <div key={d}><h3 className="part">{d === today ? 'Today' : d}</h3>
          {es.map((e) => {
            const m = moods[e.mood_log_id]
            return <div key={e.id} className="card row between"><span>{e.body}{m && <span className="badge" style={{ background: COLOR[m.core], marginLeft: '.5rem' }}>{m.secondary || m.core}</span>}</span>
              <span className="row"><button className="link" onClick={() => setEd(e)}>Edit</button><button className="link" onClick={async () => { await db.from('quotes').insert({ text: e.body, source: 'My gratitude' }); setSaved([...saved, e.id]) }}>{saved.includes(e.id) ? 'Saved' : 'Save as quote'}</button><button className="link" onClick={async () => { await db.from('gratitude_entries').delete().eq('id', e.id); load() }}>Delete</button></span></div>
          })}</div>
      ))}
      {ed && <EditSheet title="Edit entry" onClose={() => setEd(null)} initial={{ body: ed.body }}
        fields={[{ k: 'body', label: 'What are you grateful for?', type: 'textarea' }]}
        onSave={async (v) => { if (v.body.trim()) await db.from('gratitude_entries').update({ body: v.body.trim() }).eq('id', ed.id); load(); setPast(null) }} />}
    </section>
  )
}
