import { useEffect, useState } from 'react'
import { supabase as db } from './supabase'
import Tasks from './features/tasks/Tasks'
import Habits from './features/habits/Habits'
import Gratitude from './features/gratitude/Gratitude'
import Mood from './features/mood/Mood'
import Money from './features/money/Money'
import Meals from './features/meals/Meals'

// Add new sections here; set `ready: true` and `view` once built.
const SECTIONS = [
  { id: 'tasks', label: 'Tasks', ready: true, view: Tasks },
  { id: 'habits', label: 'Habits', ready: true, view: Habits },
  { id: 'gratitude', label: 'Gratitude', ready: true, view: Gratitude },
  { id: 'mood', label: 'Mood', ready: true, view: Mood },
  { id: 'money', label: 'Money', ready: true, view: Money },
  { id: 'meals', label: 'Meals & weight', ready: true, view: Meals },
]

export default function App() {
  const [session, setSession] = useState(undefined)
  const [section, setSection] = useState('tasks')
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
    db.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    })

  if (session === undefined) return null
  if (!session)
    return (
      <main className="login">
        <h1>Babarakesh's Brain</h1>
        <p>Everything about me, in one quiet place.</p>
        <button className="primary" onClick={signIn}>Sign in with Google</button>
      </main>
    )

  const Current = SECTIONS.find((s) => s.id === section).view
  return (
    <div className="shell">
      <nav>
        <h1>Babarakesh's Brain</h1>
        {SECTIONS.map((s) => (
          <button key={s.id} disabled={!s.ready} className={section === s.id ? 'on' : ''} onClick={() => setSection(s.id)}>
            {s.label}{!s.ready && <small> soon</small>}
          </button>
        ))}
        <div className="spacer" />
        <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? 'Dark theme' : 'Light theme'}</button>
        <button onClick={() => db.auth.signOut()}>Sign out</button>
      </nav>
      <main><Current /></main>
    </div>
  )
}
