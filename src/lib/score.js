// A "better day": the 1-5 day rating when there is one, otherwise mood + energy. Scores run 0 to 1.
export const VAL = { Joyful: 1, Powerful: 0.85, Peaceful: 0.8, Sad: 0.2, Mad: 0.15, Scared: 0.2 }
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length
export function dayScores(entries, moods) {
  const out = {}, by = {}
  moods.forEach((m) => (by[m.log_date] ||= []).push(m))
  Object.entries(by).forEach(([d, ms]) => {
    const v = mean(ms.map((m) => VAL[m.core] ?? 0.5)), e = ms.filter((m) => m.energy).map((m) => (m.energy - 1) / 4)
    out[d] = e.length ? (v + mean(e)) / 2 : v
  })
  entries.forEach((e) => { if (e.rating) out[e.entry_date] = (e.rating - 1) / 4 })
  return out
}
export const BETTER = 0.6
