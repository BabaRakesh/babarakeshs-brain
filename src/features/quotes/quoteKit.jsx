import { useEffect, useState } from 'react'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'

export const grad = (id = '') => 'g' + ([...id].reduce((s, c) => s + c.charCodeAt(0), 0) % 6)

// One quote per day, the same everywhere. Cycles through your "in rotation" quotes without repeating until all are used.
export async function quoteOfDay(today) {
  const [{ data: qs }, { data: e }] = await Promise.all([
    db.from('quotes').select('*').eq('in_rotation', true).order('id'),
    db.from('daily_entries').select('id,quote_id').eq('entry_date', today).maybeSingle(),
  ])
  if (!qs?.length) return null
  const kept = e?.quote_id && qs.find((q) => q.id === e.quote_id)
  if (kept) return kept
  const pick = qs[Math.floor(new Date(today + 'T00:00:00') / 864e5) % qs.length]
  if (e) await db.from('daily_entries').update({ quote_id: pick.id }).eq('id', e.id)
  else await db.from('daily_entries').insert({ entry_date: today, quote_id: pick.id })
  return pick
}

export const QuoteCard = ({ q, onClick }) => (
  <button className={`qcard ${grad(q.id)}`} onClick={onClick}>
    <span className="qt">{q.text}</span>
    {(q.author || q.favorite) && <span className="qa">{q.author}{q.favorite ? ' ♥' : ''}</span>}
  </button>
)

// Full-screen reader: swipe, arrow keys, or the side arrows
export function Reader({ list, index, onClose, onFav, onRot, onEdit, onDelete }) {
  const [i, setI] = useState(index), [x0, setX0] = useState(null)
  const q = list[i]
  const go = (d) => setI((v) => Math.min(list.length - 1, Math.max(0, v + d)))
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  useEffect(() => { if (!q) onClose() }, [q])
  if (!q) return null
  return (
    <div className={`reader ${grad(q.id)}`} onTouchStart={(e) => setX0(e.touches[0].clientX)}
      onTouchEnd={(e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (dx > 60) go(-1); else if (dx < -60) go(1); setX0(null) }}>
      <div className="rbar"><small>{i + 1} / {list.length}</small><button onClick={onClose}>Close</button></div>
      <button className="rnav l" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous">‹</button>
      <button className="rnav r" onClick={() => go(1)} disabled={i === list.length - 1} aria-label="Next">›</button>
      <p className="qt">“{q.text}”</p>
      {(q.author || q.source) && <div className="qa">{q.author}{q.author && q.source ? ' · ' : ''}{q.source}</div>}
      {q.themes?.length > 0 && <div className="rtags">{q.themes.map((t) => <span key={t}>{t}</span>)}</div>}
      <div className="racts">
        {onFav && <button onClick={() => onFav(q)}>{q.favorite ? '♥ Favourite' : '♡ Favourite'}</button>}
        {onRot && <button onClick={() => onRot(q)}>{q.in_rotation ? 'In daily rotation' : 'Out of rotation'}</button>}
        {onEdit && <button onClick={() => onEdit(q)}>Edit</button>}
        {onDelete && <button onClick={() => onDelete(q)}>Delete</button>}
      </div>
    </div>
  )
}

// Planner card for today's quote
export function QuoteBlock({ today }) {
  const [q, setQ] = useState(null), [open, setOpen] = useState(false)
  useEffect(() => { quoteOfDay(today).then(setQ) }, [])
  if (!q) return null
  const fav = async (x) => { await db.from('quotes').update({ favorite: !x.favorite }).eq('id', x.id); setQ({ ...x, favorite: !x.favorite }) }
  return (
    <>
      <button className={`qblock ${grad(q.id)}`} onClick={() => setOpen(true)}>
        <span className="qt">{q.text}</span>{q.author && <span className="qa">{q.author}</span>}
      </button>
      {open && <Reader list={[q]} index={0} onClose={() => setOpen(false)} onFav={fav} />}
    </>
  )
}

export const SplashView = ({ q, out, onClick }) => (
  <div className={`splash ${out ? 'out' : ''}`} onClick={onClick}>
    <p className="qt">“{q.text}”</p>
    {q.author && <div className="qa">{q.author}</div>}
    <img src="logo-white.svg" alt="" />
    <small>tap to continue</small>
  </div>
)

// Shown for a few seconds each time the app is opened
export function QuoteSplash() {
  const [q, setQ] = useState(null), [out, setOut] = useState(false), [gone, setGone] = useState(sessionStorage.getItem('splash') === '1')
  useEffect(() => { if (gone) return; sessionStorage.setItem('splash', '1'); quoteOfDay(fmt(new Date())).then(setQ) }, [])
  useEffect(() => {
    if (!q) return
    const a = setTimeout(() => setOut(true), 3800), b = setTimeout(() => setGone(true), 4300)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [q])
  if (gone || !q) return null
  return <SplashView q={q} out={out} onClick={() => { setOut(true); setTimeout(() => setGone(true), 400) }} />
}
