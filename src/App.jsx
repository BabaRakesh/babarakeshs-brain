import { useEffect, useState } from 'react'
import { supabase as db } from './supabase'
import Planner from './features/planner/Planner'
import Tasks from './features/tasks/Tasks'
import Habits from './features/habits/Habits'
import Gratitude from './features/gratitude/Gratitude'
import Mood from './features/mood/Mood'
import Money from './features/money/Money'
import Meals from './features/meals/Meals'

// Add new sections here. Ids in DOCK sit on the phone dock; the rest live under "More".
const SECTIONS = [
  { id: 'planner', label: 'Planner', icon: '📅', view: Planner },
  { id: 'tasks', label: 'Tasks', icon: '✅', view: Tasks },
  { id: 'habits', label: 'Habits', icon: '🌱', view: Habits },
  { id: 'money', label: 'Money', icon: '💰', view: Money },
  { id: 'gratitude', label: 'Gratitude', icon: '🙏', view: Gratitude },
  { id: 'mood', label: 'Mood', icon: '🌈', view: Mood },
  { id: 'meals', label: 'Meals & weight', icon: '🍎', view: Meals },
]
const DOCK = ['planner', 'tasks', 'habits', 'money']

export default function App() {
  const [session, setSession] = useState(undefined)
  const [section, setSection] = useState('planner')
  const [more, setMore] = useState(false)
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'light')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = db.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const signIn = () =>
    db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname } })

  if (session === undefined) return null
  if (!session)
    return (
      <main className="login">
        <h1 className="brand">Babarakesh's Brain</h1>
        <p>Everything about me, in one quiet place.</p>
        <button className="primary" onClick={signIn}>Sign in with Google</button>
      </main>
    )

  const Current = SECTIONS.find((s) => s.id === section).view
  const go = (id) => { setSection(id); setMore(false) }
  const toggleTheme = () => setTheme(theme === 'light' ? 'dark' : 'light')
  return (
    <div className="shell">
      <aside className="side">
        <h1 className="brand">Babarakesh's Brain</h1>
        {SECTIONS.map((s) => <button key={s.id} className={section === s.id ? 'on' : ''} onClick={() => go(s.id)}>{s.icon} {s.label}</button>)}
        <div className="spacer" />
        <button onClick={toggleTheme}>{theme === 'light' ? '🌙 Dark theme' : '☀️ Light theme'}</button>
        <button onClick={() => db.auth.signOut()}>Sign out</button>
      </aside>

      <main><Current key={section} /></main>

      <nav className="dock">
        {DOCK.map((id) => { const s = SECTIONS.find((x) => x.id === id); return (
          <button key={id} className={section === id ? 'on' : ''} onClick={() => go(id)}><span>{s.icon}</span>{s.label}</button>) })}
        <button className={!DOCK.includes(section) ? 'on' : ''} onClick={() => setMore(true)}><span>⋯</span>More</button>
      </nav>

      {more && (
        <div className="scrim" onClick={() => setMore(false)}>
          <div className="sheet menu" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-bar"><strong>More</strong><button className="link" onClick={() => setMore(false)}>Close</button></div>
            {SECTIONS.filter((s) => !DOCK.includes(s.id)).map((s) => <button key={s.id} onClick={() => go(s.id)}>{s.icon} {s.label}</button>)}
            <button onClick={toggleTheme}>{theme === 'light' ? '🌙 Dark theme' : '☀️ Light theme'}</button>
            <button onClick={() => db.auth.signOut()}>Sign out</button>
          </div>
        </div>
      )}
    </div>
  )
}
