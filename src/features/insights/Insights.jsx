import { useEffect, useState } from 'react'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays, scheduled, isDone } from '../../lib/habitStats'
import { dayScores, BETTER } from '../../lib/score'
import { COLOR } from '../mood/wheel'
import { getReview, ReflectionSheet } from './Reflection'

const TABS = ['Month', 'Patterns', 'Recap', 'Year']
const inr = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN')
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null)
const span = (a, b) => { const o = []; for (let d = a; d <= b; d = addDays(d, 1)) o.push(d); return o }
const monthLabel = (ms) => new Date(ms + 'T00:00:00').toLocaleDateString('en', { month: 'long', year: 'numeric' })
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); return fmt(new Date(y, mo - 1 + k, 1)).slice(0, 7) }
const localDay = (ts) => fmt(new Date(ts))

async function rows(table, col, from, to, sel = '*') {
  let out = [], i = 0
  for (;;) {
    const { data } = await db.from(table).select(sel).gte(col, from).lte(col, to).range(i, i + 999)
    out = out.concat(data || [])
    if (!data || data.length < 1000) break
    i += 1000
  }
  return out
}
const topCore = (ms) => { const c = {}; ms.forEach((m) => (c[m.core] = (c[m.core] || 0) + 1)); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] }

// share of scheduled days a habit was done within [from, to], ignoring rest days
function habitPct(h, L, from, to, today) {
  const made = fmt(new Date(h.created_at)), end = to > today ? today : to, start = from < made ? made : from
  if (start > end) return null
  if (h.schedule.type === 'weekly') {
    let done = 0
    for (let d = start; d <= end; d = addDays(d, 1)) if (isDone(h, L[h.id + '|' + d])) done++
    return Math.min(1, done / (h.schedule.times * Math.max(1, Math.ceil(((new Date(end) - new Date(start)) / 864e5 + 1) / 7))))
  }
  let due = 0, done = 0
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!scheduled(h, d)) continue
    const l = L[h.id + '|' + d]
    if (l?.status === 'rest') continue
    due++; if (isDone(h, l)) done++
  }
  return due ? done / due : null
}

export async function makePoster(S) {
  await Promise.all([document.fonts.load('italic 400 64px Fraunces'), document.fonts.load('600 64px Outfit'), document.fonts.load('500 30px Inter')]).catch(() => {})
  const W = 1080, H = 1350, c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#603f8b'); bg.addColorStop(1, '#24153f')
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath() }
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'
  g.font = '600 34px Outfit, Inter, sans-serif'; g.globalAlpha = 0.7; g.fillText(S.year, 80, 130)
  g.globalAlpha = 1; g.font = 'italic 400 128px Fraunces, Georgia, serif'; g.fillText(S.month, 80, 260)
  const tiles = [['Habits', S.habits], ['Tasks done', S.tasks], ['Journal days', S.journal], ['Day rating', S.rating], ['Spent', S.spent], ['Weight', S.weight]]
  tiles.forEach(([label, v], i) => {
    const x = 80 + (i % 2) * 450, y = 340 + Math.floor(i / 2) * 230
    rr(x, y, 420, 200, 28); g.fillStyle = 'rgba(255,255,255,.12)'; g.fill()
    g.fillStyle = '#fff'; g.font = '600 84px Outfit, Inter, sans-serif'; g.fillText(v, x + 36, y + 108)
    g.globalAlpha = 0.7; g.font = '500 28px Inter, sans-serif'; g.fillText(label.toUpperCase(), x + 36, y + 160); g.globalAlpha = 1
  })
  let y = 1070
  if (S.mood) { g.fillStyle = COLOR[S.mood]; g.beginPath(); g.arc(98, y - 12, 14, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '500 36px Inter, sans-serif'; g.fillText(`Mostly ${S.mood.toLowerCase()}`, 130, y); y += 70 }
  if (S.best) { g.globalAlpha = 0.85; g.font = 'italic 400 38px Fraunces, Georgia, serif'; g.fillText(S.best.length > 54 ? S.best.slice(0, 52) + '…' : S.best, 80, y); g.globalAlpha = 1 }
  try {
    const img = new Image(); img.src = 'logo-white.svg'; await img.decode()
    g.drawImage(img, W - 190, H - 190, 110, 110)
  } catch { /* logo optional */ }
  g.globalAlpha = 0.6; g.font = '500 28px Inter, sans-serif'; g.fillStyle = '#fff'; g.fillText("Babarakesh's Brain", 80, H - 100); g.globalAlpha = 1
  return new Promise((res) => c.toBlob(res, 'image/png'))
}

export default function Insights() {
  const today = fmt(new Date())
  const [tab, setTab] = useState('Month'), [month, setMonth] = useState(today.slice(0, 7)), [range, setRange] = useState(90), [year, setYear] = useState(+today.slice(0, 4))
  const [M, setM] = useState(null), [Pt, setPt] = useState(null), [Y, setY] = useState(null), [rev, setRev] = useState(null), [edRev, setEdRev] = useState(false)
  const [yMode, setYMode] = useState('mood'), [pick, setPick] = useState(null), [poster, setPoster] = useState(null), [busy, setBusy] = useState(false)
  const ms = month + '-01', me = fmt(new Date(+month.slice(0, 4), +month.slice(5, 7), 0))

  const loadMonth = async () => {
    setM(null); setPoster(null)
    const p0 = addDays(ms, -1) + 'T00:00:00', p1 = addDays(me, 1) + 'T23:59:59'
    const [habits, hl, tdone, tdue, moods, tx, weights, entries, grat, quotes, meals, cats, rv] = await Promise.all([
      db.from('habits').select('*').then((r) => r.data || []), rows('habit_logs', 'log_date', ms, me), rows('tasks', 'completed_at', p0, p1), rows('tasks', 'due_date', ms, me),
      rows('mood_logs', 'log_date', ms, me), rows('transactions', 'txn_date', ms, me), rows('weights', 'log_date', ms, me), rows('daily_entries', 'entry_date', ms, me),
      rows('gratitude_entries', 'log_date', ms, me), rows('quotes', 'created_at', p0, p1), rows('meal_logs', 'log_date', ms, me, 'log_date,kcal'),
      db.from('categories').select('id,name,parent_id').then((r) => r.data || []), getReview(ms),
    ])
    setM({ habits, L: Object.fromEntries(hl.map((x) => [x.habit_id + '|' + x.log_date, x])), tdone: tdone.filter((t) => t.status === 'done' && localDay(t.completed_at) >= ms && localDay(t.completed_at) <= me),
      tdue: tdue.filter((t) => !t.parent_id), moods, tx, weights, entries, grat, quotes: quotes.filter((q) => localDay(q.created_at) >= ms && localDay(q.created_at) <= me), meals, cats })
    setRev(rv)
  }
  const loadPat = async () => {
    setPt(null)
    const from = addDays(today, -(range - 1)), p0 = addDays(from, -1) + 'T00:00:00', p1 = addDays(today, 1) + 'T23:59:59'
    const [habits, hl, moods, entries, tx, meals, tdone, grat] = await Promise.all([
      db.from('habits').select('*').then((r) => r.data || []), rows('habit_logs', 'log_date', from, today), rows('mood_logs', 'log_date', from, today), rows('daily_entries', 'entry_date', from, today),
      rows('transactions', 'txn_date', from, today), rows('meal_logs', 'log_date', from, today, 'log_date,kcal'), rows('tasks', 'completed_at', p0, p1), rows('gratitude_entries', 'log_date', from, today),
    ])
    setPt({ from, habits, L: Object.fromEntries(hl.map((x) => [x.habit_id + '|' + x.log_date, x])), moods, entries, tx, meals, tdone: tdone.filter((t) => t.status === 'done'), grat })
  }
  const loadYear = async () => {
    setY(null); setPick(null)
    const [moods, entries] = await Promise.all([rows('mood_logs', 'log_date', `${year}-01-01`, `${year}-12-31`), rows('daily_entries', 'entry_date', `${year}-01-01`, `${year}-12-31`)])
    setY({ moods, entries })
  }
  useEffect(() => { loadMonth() }, [month])
  useEffect(() => { if (tab === 'Patterns') loadPat() }, [tab, range])
  useEffect(() => { if (tab === 'Year') loadYear() }, [tab, year])

  // ---------- Month numbers ----------
  let S = null
  if (M) {
    const hv = M.habits.map((h) => ({ h, v: habitPct(h, M.L, ms, me, today) })).filter((x) => x.v !== null).sort((a, b) => b.v - a.v)
    const hAvg = mean(hv.map((x) => x.v)), ratings = M.entries.filter((e) => e.rating).map((e) => e.rating)
    const spent = M.tx.filter((t) => t.kind === 'expense').reduce((s, t) => s + +t.amount, 0), inc = M.tx.filter((t) => t.kind === 'income').reduce((s, t) => s + +t.amount, 0)
    const saved = M.tx.filter((t) => t.kind === 'saving').reduce((s, t) => s + +t.amount, 0)
    const cat = {}
    M.tx.filter((t) => t.kind === 'expense' && t.category_id).forEach((t) => { const c = M.cats.find((x) => x.id === t.category_id), top = c?.parent_id ? M.cats.find((x) => x.id === c.parent_id) : c; if (top) cat[top.name] = (cat[top.name] || 0) + +t.amount })
    const w = M.weights.slice().sort((a, b) => a.log_date.localeCompare(b.log_date)), dayK = {}
    M.meals.forEach((x) => (dayK[x.log_date] = (dayK[x.log_date] || 0) + +x.kcal))
    const scores = dayScores(M.entries, M.moods), best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]
    const journalDays = M.entries.filter((e) => e.journal || e.highlight).length
    S = { hv, hAvg, ratings, spent, inc, saved, topCats: Object.entries(cat).sort((a, b) => b[1] - a[1]).slice(0, 3), w, kcal: mean(Object.values(dayK)), scores, journalDays,
      tasksDone: M.tdone.length, dueDone: M.tdue.filter((t) => t.status === 'done').length, dueAll: M.tdue.filter((t) => t.status !== 'skipped').length, top: topCore(M.moods),
      energy: mean(M.moods.filter((m) => m.energy).map((m) => m.energy)), bestDay: best && M.entries.find((e) => e.entry_date === best[0]) }
  }
  const savePoster = async () => {
    setBusy(true)
    const e = S.bestDay
    const blob = await makePoster({ month: new Date(ms + 'T00:00:00').toLocaleDateString('en', { month: 'long' }), year: month.slice(0, 4), habits: S.hAvg === null ? '–' : Math.round(S.hAvg * 100) + '%', tasks: String(S.tasksDone),
      journal: String(S.journalDays), rating: S.ratings.length ? mean(S.ratings).toFixed(1) + '/5' : '–', spent: inr(S.spent),
      weight: S.w.length > 1 ? `${(S.w[S.w.length - 1].kg - S.w[0].kg > 0 ? '+' : '')}${(S.w[S.w.length - 1].kg - S.w[0].kg).toFixed(1)} kg` : '–', mood: S.top, best: e?.highlight || '' })
    setPoster(URL.createObjectURL(blob)); setBusy(false)
  }

  // ---------- Patterns ----------
  let PT = null
  if (Pt) {
    const days = span(Pt.from, today), scores = dayScores(Pt.entries, Pt.moods)
    const feat = {}
    days.forEach((d) => {
      let due = 0, done = 0
      Pt.habits.forEach((h) => { if (h.schedule.type === 'weekly' || !scheduled(h, d) || d < fmt(new Date(h.created_at))) return; const l = Pt.L[h.id + '|' + d]; if (l?.status === 'rest') return; due++; if (isDone(h, l)) done++ })
      feat[d] = { habits: due ? done / due : null, tasks: Pt.tdone.filter((t) => localDay(t.completed_at) === d).length,
        spend: Pt.tx.filter((t) => t.txn_date === d && t.kind === 'expense').reduce((s, t) => s + +t.amount, 0), kcal: Pt.meals.filter((x) => x.log_date === d).reduce((s, x) => s + +x.kcal, 0) || null,
        wrote: Pt.entries.some((e) => e.entry_date === d && (e.journal || e.highlight)) ? 1 : 0, grat: Pt.grat.filter((g) => g.log_date === d).length }
    })
    const scored = days.filter((d) => scores[d] !== undefined), good = scored.filter((d) => scores[d] >= BETTER), rest = scored.filter((d) => scores[d] < BETTER)
    const cmp = (k) => { const a = mean(good.map((d) => feat[d][k]).filter((v) => v !== null)), b = mean(rest.map((d) => feat[d][k]).filter((v) => v !== null)); return a === null || b === null ? null : [a, b] }
    const rowsP = [['Habits done', cmp('habits'), (v) => Math.round(v * 100) + '%'], ['Tasks finished', cmp('tasks'), (v) => v.toFixed(1)], ['Journaled', cmp('wrote'), (v) => Math.round(v * 100) + '%'],
      ['Gratitude notes', cmp('grat'), (v) => v.toFixed(1)], ['Spending', cmp('spend'), inr], ['Calories eaten', cmp('kcal'), (v) => Math.round(v)]].filter((r) => r[1])
    const habitAssoc = Pt.habits.filter((h) => h.schedule.type !== 'weekly').map((h) => {
      const dn = [], nd = []
      scored.forEach((d) => { if (!scheduled(h, d) || d < fmt(new Date(h.created_at))) return; const l = Pt.L[h.id + '|' + d]; if (l?.status === 'rest') return; (isDone(h, l) ? dn : nd).push(scores[d]) })
      return dn.length >= 3 && nd.length >= 3 ? { h, a: mean(dn), b: mean(nd), diff: mean(dn) - mean(nd) } : null
    }).filter(Boolean).sort((a, b) => b.diff - a.diff)
    PT = { n: scored.length, good: good.length, rest: rest.length, rows: rowsP, habitAssoc }
  }

  // ---------- Year ----------
  const yScores = Y ? dayScores(Y.entries, Y.moods) : {}
  const yMood = {}
  if (Y) { const by = {}; Y.moods.forEach((m) => (by[m.log_date] ||= []).push(m)); Object.entries(by).forEach(([d, ms2]) => (yMood[d] = topCore(ms2))) }

  const bar = (v, max, col) => <div><i style={{ width: `${Math.min(100, (v / (max || 1)) * 100)}%`, background: col }} /></div>

  return (
    <section>
      <header className="bar"><h2>Insights</h2><div className="seg">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div></header>

      {(tab === 'Month' || tab === 'Recap') && <div className="bar"><button className="chip" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button><strong>{monthLabel(ms)}</strong>
        <button className="chip" onClick={() => setMonth(shiftMonth(month, 1))}>›</button></div>}
      {(tab === 'Month' || tab === 'Recap') && !S && <p className="empty">Gathering your month…</p>}

      {tab === 'Month' && S && <>
        <div className="tiles">
          <div className="tile"><b>{S.hAvg === null ? '–' : Math.round(S.hAvg * 100) + '%'}</b><small>Habits</small></div>
          <div className="tile"><b>{S.tasksDone}</b><small>Tasks done</small></div>
          <div className="tile"><b>{S.journalDays}</b><small>Journal days</small></div>
          <div className="tile"><b>{S.ratings.length ? mean(S.ratings).toFixed(1) : '–'}</b><small>Day rating</small></div>
          <div className="tile"><b>{inr(S.spent)}</b><small>Spent</small></div>
          <div className="tile"><b>{S.w.length > 1 ? `${S.w[S.w.length - 1].kg - S.w[0].kg > 0 ? '+' : ''}${(S.w[S.w.length - 1].kg - S.w[0].kg).toFixed(1)}` : '–'}</b><small>Weight kg</small></div>
        </div>

        <h3 className="part">Habits</h3>
        <div className="card">{S.hv.length === 0 && <span className="meta">No habits tracked this month.</span>}
          {S.hv.map(({ h, v }) => <div key={h.id} className="hbar"><span>{h.name}</span>{bar(v, 1, 'var(--accent)')}<small>{Math.round(v * 100)}%</small></div>)}
          {S.hv.length > 1 && <small className="meta">Strongest: {S.hv[0].h.name} · Needs love: {S.hv[S.hv.length - 1].h.name}</small>}</div>

        <h3 className="part">Mood</h3>
        <div className="card">{M.moods.length === 0 ? <span className="meta">No moods logged this month.</span> : Object.keys(COLOR).map((c) => { const n = M.moods.filter((m) => m.core === c).length
          return n > 0 && <div key={c} className="hbar"><span>{c}</span>{bar(n, M.moods.length, COLOR[c])}<small>{Math.round((n / M.moods.length) * 100)}%</small></div> })}
          {S.energy !== null && <small className="meta">Average energy {S.energy.toFixed(1)} of 5</small>}</div>

        <h3 className="part">Tasks</h3>
        <div className="card"><span>{S.tasksDone} finished{S.dueAll ? ` · ${S.dueDone} of ${S.dueAll} due this month done` : ''}</span></div>

        <h3 className="part">Money</h3>
        <div className="card"><div className="row between"><span>Income</span><b className="amt income">{inr(S.inc)}</b></div><div className="row between"><span>Spent</span><b className="amt expense">{inr(S.spent)}</b></div>
          <div className="row between"><span>Put into goals</span><b className="amt saving">{inr(S.saved)}</b></div>
          {S.topCats.map(([n, v]) => <small key={n} className="meta">{n}: {inr(v)}</small>)}</div>

        {(S.w.length > 0 || S.kcal !== null) && <><h3 className="part">Body</h3><div className="card">
          {S.w.length > 0 && <span>{S.w[0].kg} kg → {S.w[S.w.length - 1].kg} kg across {S.w.length} weigh-in{S.w.length === 1 ? '' : 's'}</span>}
          {S.kcal !== null && <span className="meta">Average {Math.round(S.kcal)} kcal on days you logged food</span>}</div></>}

        <h3 className="part">Monthly reflection</h3>
        <div className="card">{rev ? <>{rev.word && <strong className="quote">{rev.word}</strong>}{rev.went_well && <p className="notes" style={{ margin: 0 }}><b>Went well:</b> {rev.went_well}</p>}{rev.to_change && <p className="notes" style={{ margin: 0 }}><b>To change:</b> {rev.to_change}</p>}</> : <span className="meta">You haven't reflected on this month yet.</span>}
          <button className="chip" onClick={() => setEdRev(true)}>{rev ? 'Edit reflection' : 'Write reflection'}</button></div>
        {edRev && <ReflectionSheet ms={ms} existing={rev} onClose={() => setEdRev(false)} onSaved={loadMonth} />}

        <h3 className="part">Month poster</h3>
        <div className="card"><span className="meta">A summary card of your month that you can save and share.</span>
          <button className="primary" disabled={busy} onClick={savePoster}>{busy ? 'Making it…' : 'Create poster'}</button>
          {poster && <><img src={poster} alt="Month poster" className="poster" /><a className="chip on" href={poster} download={`brain-${month}.png`}>Save image</a></>}</div>
      </>}

      {tab === 'Patterns' && <>
        <div className="row tagbar">{[30, 90, 180].map((r) => <button key={r} className={range === r ? 'chip on' : 'chip'} onClick={() => setRange(r)}>Last {r} days</button>)}</div>
        {!PT && <p className="empty">Looking for patterns…</p>}
        {PT && (PT.good < 4 || PT.rest < 4) && <p className="empty">Patterns need a few more days with a rating or mood: {PT.good} better and {PT.rest} other days so far. Keep logging and check back.</p>}
        {PT && PT.good >= 4 && PT.rest >= 4 && <>
          <p className="meta">Across {PT.n} days: {PT.good} better days and {PT.rest} other days.</p>
          <h3 className="part">On better days vs other days</h3>
          <div className="card">{PT.rows.map(([label, [a, b], f]) => { const mx = Math.max(a, b) || 1; return (
            <div key={label} className="pat"><small className="meta">{label}</small>
              <div className="pbar"><span>Better</span>{bar(a, mx, 'var(--accent)')}<small>{f(a)}</small></div>
              <div className="pbar"><span>Other</span>{bar(b, mx, 'var(--line2)')}<small>{f(b)}</small></div></div>) })}</div>
          <h3 className="part">Habits and how the day went</h3>
          <div className="card">{PT.habitAssoc.length === 0 && <span className="meta">Not enough data per habit yet.</span>}
            {PT.habitAssoc.slice(0, 5).map((x) => <div key={x.h.id} className="row between"><span>{x.h.name}</span>
              <small className="meta">day score {Math.round(x.a * 100)} when done vs {Math.round(x.b * 100)} when not</small></div>)}</div>
        </>}
        <p className="meta">These are patterns, not proof. Other things affect both your days and your habits.</p>
      </>}

      {tab === 'Recap' && S && <>
        <h3 className="part">Best days</h3>
        {M.entries.filter((e) => e.rating).sort((a, b) => b.rating - a.rating || b.entry_date.localeCompare(a.entry_date)).slice(0, 3).map((e) => (
          <div key={e.id} className="card"><div className="row between"><strong>{new Date(e.entry_date + 'T00:00:00').toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' })}</strong><small className="meta">rated {e.rating} of 5</small></div>
            {e.highlight && <span className="quote">{e.highlight}</span>}{e.journal && <p className="notes" style={{ margin: 0 }}>{e.journal.length > 220 ? e.journal.slice(0, 220) + '…' : e.journal}</p>}</div>))}
        {M.entries.filter((e) => e.rating).length === 0 && <p className="empty">Rate your days in the evening journal to see your best ones here.</p>}
        <h3 className="part">Highlights</h3>
        <div className="card">{M.entries.filter((e) => e.highlight).length === 0 && <span className="meta">No highlights this month.</span>}
          {M.entries.filter((e) => e.highlight).sort((a, b) => a.entry_date.localeCompare(b.entry_date)).map((e) => <div key={e.id} className="tl"><small className="meta">{new Date(e.entry_date + 'T00:00:00').toLocaleDateString('en', { day: 'numeric', month: 'short' })}</small><span>{e.highlight}</span></div>)}</div>
        <h3 className="part">Gratitude ({M.grat.length})</h3>
        <div className="card">{M.grat.length === 0 && <span className="meta">No gratitude notes this month.</span>}{M.grat.slice(-6).map((g) => <span key={g.id} className="notes">{g.body}</span>)}</div>
        <h3 className="part">Quotes you saved ({M.quotes.length})</h3>
        <div className="card">{M.quotes.length === 0 && <span className="meta">No new quotes this month.</span>}{M.quotes.map((q) => <span key={q.id} className="quote">“{q.text}”{q.author ? <small className="meta"> {q.author}</small> : null}</span>)}</div>
      </>}

      {tab === 'Year' && <>
        <div className="bar"><button className="chip" onClick={() => setYear(year - 1)}>‹</button><strong>{year}</strong><button className="chip" onClick={() => setYear(year + 1)}>›</button></div>
        <div className="row tagbar"><button className={yMode === 'mood' ? 'chip on' : 'chip'} onClick={() => setYMode('mood')}>Mood</button><button className={yMode === 'day' ? 'chip on' : 'chip'} onClick={() => setYMode('day')}>How the day went</button></div>
        {!Y && <p className="empty">Colouring in your year…</p>}
        {Y && <div className="ygrid">{Array.from({ length: 12 }, (_, mi) => { const n = new Date(year, mi + 1, 0).getDate(); return (
          <div key={mi} className="yrow"><span>{'JFMAMJJASOND'[mi]}</span>{Array.from({ length: 31 }, (_, di) => { if (di >= n) return <i key={di} />
            const d = `${year}-${String(mi + 1).padStart(2, '0')}-${String(di + 1).padStart(2, '0')}`, sc = yScores[d], mc = yMood[d]
            const bg = yMode === 'mood' ? (mc ? COLOR[mc] : undefined) : (sc !== undefined ? `color-mix(in srgb, var(--accent) ${Math.round(15 + sc * 85)}%, var(--soft))` : undefined)
            return <button key={di} className={`yc ${pick === d ? 'sel' : ''}`} style={{ background: bg, opacity: d > today ? 0.35 : 1 }} onClick={() => setPick(d)} aria-label={d} /> })}</div>) })}</div>}
        {pick && Y && <div className="card"><strong>{new Date(pick + 'T00:00:00').toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
          <small className="meta">{yMood[pick] ? `Mostly ${yMood[pick].toLowerCase()}` : 'No mood logged'}{Y.entries.find((e) => e.entry_date === pick)?.rating ? ` · rated ${Y.entries.find((e) => e.entry_date === pick).rating} of 5` : ''}</small>
          {Y.entries.find((e) => e.entry_date === pick)?.highlight && <span className="quote">{Y.entries.find((e) => e.entry_date === pick).highlight}</span>}</div>}
        {yMode === 'mood' && <div className="row meta">{Object.keys(COLOR).map((c) => <span key={c} className="row" style={{ gap: 4 }}><i className="dot" style={{ background: COLOR[c], width: 10, height: 10 }} />{c}</span>)}</div>}
      </>}
    </section>
  )
}
