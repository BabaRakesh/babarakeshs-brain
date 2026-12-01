// Rough estimate (Mifflin-St Jeor). A starting point, not medical advice.
export function targets(p, kg) {
  if (!p || !kg || !p.height_cm || !p.birth_year || !p.sex) return null
  const age = new Date().getFullYear() - p.birth_year
  const bmr = 10 * kg + 6.25 * p.height_cm - 5 * age + (p.sex === 'male' ? 5 : -161)
  const tdee = bmr * p.activity
  const adj = p.goal === 'lose' ? -(p.rate * 7700) / 7 : p.goal === 'gain' ? 300 : 0
  const floor = p.sex === 'male' ? 1500 : 1200
  const kcal = Math.round(Math.max(tdee + adj, floor))
  const protein = Math.round(1.6 * kg), fat = Math.round((kcal * 0.25) / 9)
  return {
    bmr: Math.round(bmr), tdee: Math.round(tdee), kcal, protein, fat,
    carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)),
    fibre: Math.round((kcal / 1000) * 14), floored: tdee + adj < floor,
  }
}
