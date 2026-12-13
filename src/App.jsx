import { useEffect, useState } from 'react'
import { supabase as db } from './supabase'
import Icon from './components/Icon'
import Planner from './features/planner/Planner'
import Tasks from './features/tasks/Tasks'
import Habits from './features/habits/Habits'
import Gratitude from './features/gratitude/Gratitude'
import Mood from './features/mood/Mood'
import Money from './features/money/Money'
import Meals from './features/meals/Meals'
import Backup from './features/backup/Backup'
import Quotes from './features/quotes/Quotes'
import Goals from './features/goals/Goals'
import Insights from './features/insights/Insights'
import { QuoteSplash } from './features/quotes/quoteKit'

// Add new sections here. Ids in DOCK sit on the phone dock; the rest live under "More".
const SECTIONS = [
  { id: 'planner', label: 'Planner', icon: 'calendar', view: Planner },
  { id: 'tasks', label: 'Tasks', icon: 'tasks', view: Tasks },
  { id: 'habits', label: 'Habits', icon: 'repeat', view: Habits },
  { id: 'money', label: 'Money', icon: 'wallet', view: Money },
  { id: 'goals', label: 'Goals', icon: 'target', view: Goals },
  { id: 'insights', label: 'Insights', icon: 'chart', view: Insights },
  { id: 'gratitude', label: 'Gratitude', icon: 'heart', view: Gratitude },
  { id: 'mood', label: 'Mood', icon: 'smile', view: Mood },
  { id: 'meals', label: 'Meals & weight', icon: 'utensils', view: Meals },
  { id: 'quotes', label: 'Quotes', icon: 'quote', view: Quotes },
  { id: 'backup', label: 'Backup', icon: 'download', view: Backup },
]
const DOCK = ['planner', 'tasks', 'habits', 'money']

// colour logo on light, light-text logo on dark (swapped by CSS)
const Logo = ({ className }) => (
  <>
    <img className={`${className} logo-l`} src="logo.svg" alt="brain" />
    <img className={`${className} logo-d`} src="logo-dark.svg" alt="" />
  </>
)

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
    const { data } = db.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      // Right after Google sign-in, hand the long-lived Google login to the Edge Function (it keeps it safe on the server)
      if (s?.provider_refresh_token) setTimeout(() => db.functions.invoke('gcal-token', { body: { action: 'store', refresh_token: s.provider_refresh_token } }), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const signIn = () =>
    db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname, scopes: 'https://www.googleapis.com/auth/calendar.events', queryParams: { access_type: 'offline', prompt: 'consent' } } })

  if (session === undefined) return null
  if (!session)
    return (
      <main className="login">
        <Logo className="logo-xl" />
        <h1>Babarakesh's Brain</h1>
        <p>Everything about you, in one quiet place.</p>
        <button className="primary" onClick={signIn}>Continue with Google</button>
      </main>
    )

  const Current = SECTIONS.find((s) => s.id === section).view
  const go = (id) => { setSection(id); setMore(false) }
  const toggleTheme = () => setTheme(theme === 'light' ? 'dark' : 'light')
  const themeBtn = <button onClick={toggleTheme}><Icon name={theme === 'light' ? 'moon' : 'sun'} size={20} /> {theme === 'light' ? 'Dark theme' : 'Light theme'}</button>
  const outBtn = <button onClick={() => db.auth.signOut()}><Icon name="logout" size={20} /> Sign out</button>
  return (
    <div className="shell">
      <aside className="side">
        <Logo className="logo-s" />
        {SECTIONS.map((s) => <button key={s.id} className={section === s.id ? 'on' : ''} onClick={() => go(s.id)}><Icon name={s.icon} size={20} /> {s.label}</button>)}
        <div className="spacer" />
        {themeBtn}{outBtn}
      </aside>

      <main><Current key={section} /></main>

      <nav className="dock">
        {DOCK.map((id) => { const s = SECTIONS.find((x) => x.id === id); return (
          <button key={id} className={section === id ? 'on' : ''} onClick={() => go(id)}><span className="ic"><Icon name={s.icon} size={22} /></span>{s.label}</button>) })}
        <button className={!DOCK.includes(section) ? 'on' : ''} onClick={() => setMore(true)}><span className="ic"><Icon name="more" size={22} /></span>More</button>
      </nav>

      <QuoteSplash />
      {more && (
        <div className="scrim" onClick={() => setMore(false)}>
          <div className="sheet menu" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-bar"><strong>More</strong><button className="link" onClick={() => setMore(false)}>Close</button></div>
            {SECTIONS.filter((s) => !DOCK.includes(s.id)).map((s) => <button key={s.id} onClick={() => go(s.id)}><Icon name={s.icon} size={20} /> {s.label}</button>)}
            {themeBtn}{outBtn}
          </div>
        </div>
      )}
    </div>
  )
}
