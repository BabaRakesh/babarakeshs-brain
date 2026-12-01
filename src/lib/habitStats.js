import { fmt } from './dates'
const d0 = (s) => new Date(s + 'T00:00:00')
export const addDays = (s, n) => { const d = d0(s); d.setDate(d.getDate() + n); return fmt(d) }
export const weekStart = (s) => addDays(s, -((d0(s).getDay() + 6) % 7)) // Monday
// daily / chosen weekdays. Weekly-target habits are "any day", so this is false for them.
export const scheduled = (h, s) =>
  h.schedule.type === 'daily' || (h.schedule.type === 'weekdays' && h.schedule.days.includes(d0(s).getDay()))
export const isDone = (h, l) => l?.status === 'done' && (h.kind === 'check' || l.count >= h.target_count)
const made = (h) => fmt(new Date(h.created_at))

// Streak + consistency. Rest days are skipped: they never break a streak or count against you.
export function stats(h, L, today) {
  const g = (s) => L[h.id + '|' + s]
  if (h.schedule.type === 'weekly') {
    const wk = (ws) => {
      let rest = 0, done = 0
      for (let i = 0; i < 7; i++) { const l = g(addDays(ws, i)); if (l?.status === 'rest') rest++; else if (isDone(h, l)) done++ }
      return { done, ok: done >= Math.min(h.schedule.times, 7 - rest) }
    }
    const cur = wk(weekStart(today))
    let streak = cur.ok ? 1 : 0
    for (let ws = addDays(weekStart(today), -7); ws >= weekStart(made(h)); ws = addDays(ws, -7)) {
      if (wk(ws).ok) streak++; else break
    }
    return { streak, unit: 'wk', label: `${cur.done}/${h.schedule.times} this week` }
  }
  let streak = 0
  for (let i = 0, s = today; s >= made(h) && i < 120; i++, s = addDays(s, -1)) {
    if (!scheduled(h, s)) continue
    const l = g(s)
    if (l?.status === 'rest') continue
    if (isDone(h, l)) streak++
    else if (s !== today) break
  }
  let due = 0, done = 0
  for (let i = 0; i < 7; i++) {
    const s = addDays(today, -i)
    if (s < made(h) || !scheduled(h, s)) continue
    const l = g(s)
    if (l?.status === 'rest') continue
    due++
    if (isDone(h, l)) done++
  }
  return { streak, unit: 'd', label: `${done} of ${due} in the last 7 days` }
}

// Never miss twice: missed yesterday and not yet done today
export function missedYesterday(h, L, today) {
  if (h.schedule.type === 'weekly') return false
  const y = addDays(today, -1), l = L[h.id + '|' + y]
  return y >= made(h) && scheduled(h, y) && l?.status !== 'rest' && !isDone(h, l) && !isDone(h, L[h.id + '|' + today])
}
