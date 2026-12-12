import { useEffect, useRef, useState } from 'react'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays, scheduled, isDone, stats } from '../../lib/habitStats'
import { COLOR } from '../mood/wheel'
import { saveEntry } from '../rhythm/Rhythm'
import Icon from '../../components/Icon'

const THEMES = {
  time: { label: 'Time of day' },
  grape: { label: 'Grape', bg: 'linear-gradient(135deg,#603f8b,#3b2562)', ink: '#ffffff', inv: '#3b2562' },
  lilac: { label: 'Lilac', bg: 'linear-gradient(135deg,#d9c8f8,#a98be6)', ink: '#1e1b2e', inv: '#ffffff' },
  sunset: { label: 'Sunset', bg: 'linear-gradient(135deg,#f7b27a,#e07a6a)', ink: '#2a1410', inv: '#ffffff' },
  midnight: { label: 'Midnight', bg: 'linear-gradient(135deg,#2d2244,#15101f)', ink: '#ffffff', inv: '#15101f' },
  mint: { label: 'Mint', bg: 'linear-gradient(135deg,#6fd0a4,#2f8f78)', ink: '#0f2a22', inv: '#ffffff' },
}
// sunrise, day, dusk, night
const byHour = (h) => h < 5 ? THEMES.midnight
  : h < 9 ? { bg: 'linear-gradient(135deg,#ffd7b5,#d9c8f8)', ink: '#2a1d44', inv: '#ffffff' }
  : h < 16 ? { bg: 'linear-gradient(135deg,#cfe0ff,#d9c8f8)', ink: '#1e1b2e', inv: '#ffffff' }
  : h < 19 ? { bg: 'linear-gradient(135deg,#f7a86b,#8a63c6)', ink: '#ffffff', inv: '#3b2562' }
  : { bg: 'linear-gradient(135deg,#4a2f78,#1c1230)', ink: '#ffffff', inv: '#1c1230' }
const wmo = (c) => c === 0 ? ['Clear', 'sun'] : c <= 3 ? ['Partly cloudy', 'cloud'] : c <= 48 ? ['Foggy', 'cloud'] : c <= 57 ? ['Drizzle', 'rain']
  : c <= 67 ? ['Rain', 'rain'] : c <= 77 ? ['Snow', 'rain'] : c <= 82 ? ['Showers', 'rain'] : c <= 86 ? ['Snow showers', 'rain'] : ['Thunderstorm', 'rain']

export function HeroView({ greeting, dateLine, theme, pct, chips, wx, wxErr, onPersonalise, onWx, children }) {
  const t = theme
  return (
    <div className="hero" style={{ background: t.bg, '--hero-ink': t.ink, '--hero-inv': t.inv }}>
      <div className="hero-top">
        <div><div className="hero-date">{dateLine}</div><h1 className="hero-hi">{greeting}</h1></div>
        <button className="hero-btn" onClick={onPersonalise} aria-label="Personalise"><Icon name="palette" size={20} /></button>
      </div>
      <div className="hero-mid">
        <div className="ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="3.5" />
          <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(pct || 0) * 0.942} 94.2`} /></svg>
          <b>{pct === null ? '–' : pct + '%'}</b></div>
        <div className="hero-sum">{chips}</div>
      </div>
      {wx ? <div className="hero-wx"><Icon name={wx.icon} size={18} /><span>{wx.temp}° {wx.label}</span><small>H {wx.hi}° · L {wx.lo}°</small></div>
        : wxErr && <button className="hero-wx link" onClick={onWx}>Allow location for weather</button>}
      {children}
    </div>
  )
}

export default function Hero({ today, ver, children }) {
  const [D, setD] = useState(null), [name, setName] = useState(''), [themeKey, setThemeKey] = useState('time')
  const [wx, setWx] = useState(null), [wxErr, setWxErr] = useState(''), [edit, setEdit] = useState(false), [nm, setNm] = useState('')
  const hour = new Date().getHours()

  useEffect(() => {
    db.auth.getUser().then(({ data }) => {
      const m = data.user?.user_metadata || {}
      setName(m.display_name ?? (m.full_name || m.name || '').split(' ')[0]); setThemeKey(m.header_theme || 'time')
    })
  }, [])
  useEffect(() => { (async () => {
    const [t, h, hl, m] = await Promise.all([
      db.from('tasks').select('id,status').is('parent_id', null).eq('due_date', today).neq('status', 'skipped'),
      db.from('habits').select('*').eq('archived', false), db.from('habit_logs').select('*').gte('log_date', addDays(today, -120)),
      db.from('mood_logs').select('core,secondary').eq('log_date', today).order('logged_at', { ascending: false }).limit(1),
    ])
    setD({ tasks: t.data || [], habits: h.data || [], L: Object.fromEntries((hl.data || []).map((x) => [x.habit_id + '|' + x.log_date, x])), mood: m.data?.[0] })
  })() }, [ver])

  const loadWeather = (force) => {
    try { const c = JSON.parse(localStorage.getItem('wx') || 'null'); if (c && !force && Date.now() - c.t < 18e5) { setWx(c); return } } catch { /* ignore */ }
    if (!navigator.geolocation) return setWxErr('unsupported')
    navigator.geolocation.getCurrentPosition(async (p) => {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.coords.latitude}&longitude=${p.coords.longitude}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto`)
        const j = await r.json(), [label, icon] = wmo(j.current.weather_code)
        const w = { t: Date.now(), temp: Math.round(j.current.temperature_2m), label, icon: icon === 'sun' && (hour >= 19 || hour < 6) ? 'moon' : icon, hi: Math.round(j.daily.temperature_2m_max[0]), lo: Math.round(j.daily.temperature_2m_min[0]) }
        localStorage.setItem('wx', JSON.stringify(w)); setWx(w); setWxErr('')
      } catch { setWxErr('failed') }
    }, () => setWxErr('denied'), { timeout: 8000, maximumAge: 36e5 })
  }
  useEffect(() => { loadWeather(false) }, [])

  let pct = null, chips = null
  if (D) {
    const due = D.habits.filter((h) => scheduled(h, today)), hd = due.filter((h) => isDone(h, D.L[h.id + '|' + today])).length
    const td = D.tasks.filter((t) => t.status === 'done').length, total = D.tasks.length + due.length
    pct = total ? Math.round(((td + hd) / total) * 100) : null
    const streak = Math.max(0, ...D.habits.map((h) => { const s = stats(h, D.L, today); return s.unit === 'd' ? s.streak : 0 }))
    chips = <>
      <span>{D.tasks.length - td} task{D.tasks.length - td === 1 ? '' : 's'} left</span>
      {due.length > 0 && <span>{hd}/{due.length} habits</span>}
      {streak > 0 && <span>{streak}d streak</span>}
      {D.mood && <span><i className="dot" style={{ background: COLOR[D.mood.core], width: 8, height: 8, marginRight: 5 }} />{D.mood.secondary || D.mood.core}</span>}
    </>
  }
  const theme = themeKey === 'time' || !THEMES[themeKey] ? byHour(hour) : THEMES[themeKey]
  const greet = hour < 5 || hour >= 22 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const save = async (patch) => { await db.auth.updateUser({ data: patch }) }

  return (
    <>
      <HeroView greeting={`${greet}${name ? ', ' + name : ''}`} dateLine={new Date(today + 'T00:00:00').toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}
        theme={theme} pct={pct} chips={chips} wx={wx} wxErr={wxErr} onWx={() => loadWeather(true)} onPersonalise={() => { setNm(name); setEdit(true) }}>{children}</HeroView>
      {edit && <div className="scrim" onClick={() => setEdit(false)}><div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-bar"><strong>Personalise</strong><button className="link" onClick={() => setEdit(false)}>Close</button></div>
        <label>Your name<input value={nm} onChange={(e) => setNm(e.target.value)} placeholder="How should I greet you?" onBlur={() => { setName(nm.trim()); save({ display_name: nm.trim() }) }} /></label>
        <span className="part" style={{ margin: 0 }}>Header colour</span>
        <div className="swatches">{Object.entries(THEMES).map(([k, v]) => (
          <button key={k} className={themeKey === k ? 'sw on' : 'sw'} onClick={() => { setThemeKey(k); save({ header_theme: k }) }}>
            <i style={{ background: k === 'time' ? 'linear-gradient(135deg,#ffd7b5,#d9c8f8 45%,#f7a86b 70%,#2d2244)' : v.bg }} />{v.label}</button>))}</div>
      </div></div>}
    </>
  )
}

// MUJI-style ruled page: type directly, it saves itself into the day's journal entry
export function PaperNote({ date, entry }) {
  const first = entry?.journal || ''
  const [txt, setTxt] = useState(first), [state, setState] = useState('')
  const last = useRef(first), ta = useRef(null), cur = useRef(first)
  cur.current = txt
  useEffect(() => { const inc = entry?.journal || ''; if (inc !== last.current && txt === last.current) { setTxt(inc); last.current = inc } }, [entry?.journal])
  useEffect(() => {
    if (txt === last.current) return
    setState('…')
    const id = setTimeout(async () => { await saveEntry(date, { journal: txt.trim() ? txt : null }); last.current = txt; setState('Saved'); setTimeout(() => setState(''), 1500) }, 900)
    return () => clearTimeout(id)
  }, [txt])
  useEffect(() => () => { if (cur.current !== last.current) saveEntry(date, { journal: cur.current.trim() ? cur.current : null }) }, [])
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.max(el.scrollHeight, 270) + 'px' } }, [txt])
  return (
    <div className="paper">
      <div className="paper-h"><span>{new Date(date + 'T00:00:00').toLocaleDateString('en', { day: 'numeric', month: 'short' }).toUpperCase()}</span><span>NOTES<em className="paper-s">{state}</em></span></div>
      <textarea ref={ta} value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Write about the day…" aria-label="Notes for the day" />
    </div>
  )
}
