// Local-time YYYY-MM-DD (avoids UTC shifts)
export const fmt = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// Next due date for a repeating task: {type:'days',n} or {type:'weekdays',days:[0-6]}
export function nextDate(from, r) {
  const d = new Date(from + 'T00:00:00')
  if (r.type === 'days') d.setDate(d.getDate() + r.n)
  else do d.setDate(d.getDate() + 1); while (!r.days.includes(d.getDay()))
  return fmt(d)
}
