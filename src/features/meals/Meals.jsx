import { useEffect, useState } from 'react'
import EditSheet from '../../components/EditSheet'
import Sheet from '../../components/Sheet'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays, weekStart } from '../../lib/habitStats'
import { targets } from '../../lib/nutrition'

const TABS = ['Log', 'Plan', 'Weight', 'Foods', 'Targets']
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack']
const N = ['kcal', 'protein', 'carbs', 'fat', 'fibre', 'sugar']
const USDA_KEY = import.meta.env.VITE_USDA_API_KEY || 'DEMO_KEY'
const r1 = (n) => Math.round((+n || 0) * 10) / 10
const sumN = (rows, k) => rows.reduce((s, x) => s + (+x[k] || 0), 0)
const amount = (q, l) => (l === '1 g' ? `${r1(q)} g` : `${r1(q)} × ${l}`)
const d0 = (s) => new Date(s + 'T00:00:00')

// API foods are stored per 1 g so "quantity" is simply grams
const perGram = (name, src, n) => ({ name, src, serving_label: '1 g', qty0: 100, ...Object.fromEntries(N.map((k) => [k, (+n[k] || 0) / 100])) })
const off = async (s) => {
  const r = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(s)}&search_simple=1&action=process&json=1&page_size=8&fields=product_name,brands,nutriments`)
  const j = await r.json()
  return (j.products || []).filter((p) => p.product_name && p.nutriments?.['energy-kcal_100g'] != null).map((p) => {
    const n = p.nutriments
    return perGram(p.brands ? `${p.product_name} (${p.brands.split(',')[0]})` : p.product_name, 'Open Food Facts',
      { kcal: n['energy-kcal_100g'], protein: n.proteins_100g, carbs: n.carbohydrates_100g, fat: n.fat_100g, fibre: n.fiber_100g, sugar: n.sugars_100g })
  })
}
const usda = async (s) => {
  const r = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(s)}&pageSize=8&dataType=Foundation,SR%20Legacy&api_key=${USDA_KEY}`)
  const j = await r.json()
  return (j.foods || []).map((f) => {
    const g = (...ids) => { for (const id of ids) { const v = f.foodNutrients.find((x) => String(x.nutrientNumber) === id)?.value; if (v) return v } return 0 }
    return perGram(f.description, 'USDA', { kcal: g('208', '957', '958'), protein: g('203'), carbs: g('205'), fat: g('204'), fibre: g('291'), sugar: g('269') })
  })
}

export default function Meals() {
  const today = fmt(new Date())
  const [tab, setTab] = useState('Log')
  const [foods, setFoods] = useState([]), [profile, setProfile] = useState(null), [weights, setWeights] = useState([]), [meas, setMeas] = useState([])
  const [date, setDate] = useState(today), [logs, setLogs] = useState([])
  const [ws, setWs] = useState(weekStart(today)), [plans, setPlans] = useState([])

  const load = async () => {
    const [f, p, w, m] = await Promise.all([
      db.from('foods').select('*').order('name'), db.from('body_profile').select('*').maybeSingle(),
      db.from('weights').select('*').order('log_date'), db.from('measurements').select('*').order('log_date'),
    ])
    setFoods(f.data || []); setProfile(p.data || null); setWeights(w.data || []); setMeas(m.data || [])
  }
  const loadLogs = async () => { const { data } = await db.from('meal_logs').select('*').eq('log_date', date).order('created_at'); setLogs(data || []) }
  const loadPlans = async () => { const { data } = await db.from('meal_plans').select('*').gte('plan_date', ws).lte('plan_date', addDays(ws, 6)).order('created_at'); setPlans(data || []) }
  useEffect(() => { load() }, [])
  useEffect(() => { loadLogs() }, [date])
  useEffect(() => { loadPlans() }, [ws])

  const kg = weights.length ? +weights[weights.length - 1].kg : null
  const T = targets(profile, kg)
  return (
    <section>
      <header className="bar"><h2>Meals & weight</h2>
        <div className="seg">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div></header>
      {tab === 'Log' && <Log {...{ date, setDate, logs, foods, T, loadLogs }} />}
      {tab === 'Plan' && <Plan {...{ ws, setWs, plans, foods, loadPlans, loadLogs, today }} />}
      {tab === 'Weight' && <Weight {...{ weights, meas, profile, load, today }} />}
      {tab === 'Foods' && <Foods {...{ foods, load }} />}
      {tab === 'Targets' && <Targets {...{ profile, kg, T, load }} />}
    </section>
  )
}

function AddFood({ foods, onAdd }) {
  const [q, setQ] = useState(''), [res, setRes] = useState([]), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const [d, setD] = useState(null), [qty, setQty] = useState(1), [meal, setMeal] = useState('breakfast')
  const search = async (e) => {
    e.preventDefault()
    const s = q.trim()
    if (!s) return
    setBusy(true); setErr('')
    const mine = foods.filter((f) => f.name.toLowerCase().includes(s.toLowerCase())).map((f) => ({ ...f, src: 'Yours', qty0: 1 }))
    const [o, u] = await Promise.allSettled([off(s), usda(s)])
    setRes([...mine, ...(o.value || []), ...(u.value || [])])
    if (o.status === 'rejected' || u.status === 'rejected') setErr('One food database could not be reached. Showing what loaded.')
    setBusy(false)
  }
  const add = () => {
    const row = { name: d.name, qty: +qty, serving_label: d.serving_label, meal, food_id: d.src === 'Yours' ? d.id : null }
    N.forEach((k) => (row[k] = r1((d[k] || 0) * qty)))
    onAdd(row); setD(null); setRes([]); setQ('')
  }
  return (
    <div className="card form">
      <form className="row" onSubmit={search}>
        <input className="grow" placeholder="Search foods (your foods, Open Food Facts, USDA)" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button></form>
      {err && <small className="late">{err}</small>}
      {!d && res.map((f, i) => (
        <div key={i} className="row between"><span>{f.name}<small className="meta"> {f.src} · {Math.round(f.kcal * (f.serving_label === '1 g' ? 100 : 1))} kcal per {f.serving_label === '1 g' ? '100 g' : f.serving_label}</small></span>
          <button className="chip" onClick={() => { setD(f); setQty(f.qty0) }}>Choose</button></div>
      ))}
      {d && <>
        <strong>{d.name}</strong>
        <div className="row"><input type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} /><span>× {d.serving_label}</span>
          <select value={meal} onChange={(e) => setMeal(e.target.value)}>{MEALS.map((m) => <option key={m}>{m}</option>)}</select></div>
        <small className="meta">{r1(d.kcal * qty)} kcal · P {r1(d.protein * qty)} · C {r1(d.carbs * qty)} · F {r1(d.fat * qty)} g</small>
        <div className="row"><button className="primary" onClick={add}>Add</button><button className="link" onClick={() => setD(null)}>Back</button></div></>}
    </div>
  )
}

function Log({ date, setDate, logs, foods, T, loadLogs }) {
  const [ed, setEd] = useState(null)
  const e = (k) => sumN(logs, k)
  return <>
    <div className="bar"><button className="chip" onClick={() => setDate(addDays(date, -1))}>‹</button><strong>{date}</strong><button className="chip" onClick={() => setDate(addDays(date, 1))}>›</button></div>
    <div className="card">
      <div className="row between"><strong>{Math.round(e('kcal'))} kcal</strong><span className="meta">{T ? `of ${T.kcal}` : 'set targets in the Targets tab'}</span></div>
      {T && <progress className={e('kcal') > T.kcal ? 'over' : ''} value={Math.min(e('kcal'), T.kcal)} max={T.kcal} />}
      <small className="meta">Protein {Math.round(e('protein'))}{T ? `/${T.protein}` : ''} g · Carbs {Math.round(e('carbs'))}{T ? `/${T.carbs}` : ''} g · Fat {Math.round(e('fat'))}{T ? `/${T.fat}` : ''} g · Fibre {Math.round(e('fibre'))}{T ? `/${T.fibre}` : ''} g · Sugar {Math.round(e('sugar'))} g</small>
    </div>
    <AddFood foods={foods} onAdd={async (row) => { await db.from('meal_logs').insert({ ...row, log_date: date }); loadLogs() }} />
    {MEALS.map((m) => { const rows = logs.filter((x) => x.meal === m); return rows.length > 0 && <div key={m}><h3 className="part">{m}</h3>
      {rows.map((x) => <div key={x.id} className="card row between"><span>{x.name}<small className="meta"> {amount(x.qty, x.serving_label)}</small></span>
        <span className="row"><b>{Math.round(x.kcal)} kcal</b><button className="link" onClick={() => setEd(x)}>Edit</button><button className="link" onClick={async () => { await db.from('meal_logs').delete().eq('id', x.id); loadLogs() }}>Delete</button></span></div>)}</div> })}
    {ed && <EditSheet title="Edit food" onClose={() => setEd(null)}
      initial={{ name: ed.name, meal: ed.meal, qty: ed.qty, ...Object.fromEntries(N.map((k) => [k, ed[k]])) }}
      fields={[
        { k: 'name', label: 'Food' }, { k: 'meal', label: 'Meal', type: 'select', options: MEALS.map((m) => [m, m]) },
        { k: 'qty', label: `Amount (× ${ed.serving_label || 'serving'})`, type: 'number' },
        ...N.map((k) => ({ k, label: k === 'kcal' ? 'Calories (kcal)' : `${k} (g)`, type: 'number' })),
      ]}
      onSave={async (v) => {
        const qty = parseFloat(v.qty) > 0 ? parseFloat(v.qty) : +ed.qty
        const typed = N.some((k) => r1(v[k]) !== r1(ed[k]))
        const row = { name: v.name.trim() || ed.name, meal: v.meal, qty }
        N.forEach((k) => (row[k] = typed ? r1(v[k]) : r1((+ed[k] / (+ed.qty || 1)) * qty)))  // changing only the amount rescales nutrition
        await db.from('meal_logs').update(row).eq('id', ed.id); loadLogs()
      }} />}
  </>
}

function Plan({ ws, setWs, plans, foods, loadPlans, loadLogs, today }) {
  const [open, setOpen] = useState(null), [got, setGot] = useState({})
  const agg = {}
  plans.forEach((p) => { const k = p.name + '|' + p.serving_label; (agg[k] ||= { name: p.name, label: p.serving_label, qty: 0 }).qty += +p.qty })
  return <>
    <div className="bar"><button className="chip" onClick={() => setWs(addDays(ws, -7))}>‹</button><strong>Week of {ws}</strong><button className="chip" onClick={() => setWs(addDays(ws, 7))}>›</button></div>
    {Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((d) => {
      const items = plans.filter((p) => p.plan_date === d)
      return <div key={d} className="card">
        <div className="row between"><strong>{d0(d).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' })}{d === today && ' (today)'}</strong>
          <span className="row"><small className="meta">{Math.round(sumN(items, 'kcal'))} kcal</small><button className="chip" onClick={() => setOpen(open === d ? null : d)}>{open === d ? 'Close' : '+ Add'}</button></span></div>
        {items.map((p) => <div key={p.id} className="row between"><span className={p.done ? 'meta' : ''}>{p.meal}: {p.name}<small className="meta"> {amount(p.qty, p.serving_label)} · {Math.round(p.kcal)} kcal</small></span>
          <span className="row">{!p.done && <button className="link" onClick={async () => { const { id, created_at, done, plan_date, ...row } = p; await db.from('meal_logs').insert({ ...row, log_date: plan_date }); await db.from('meal_plans').update({ done: true }).eq('id', id); loadPlans(); loadLogs() }}>Log it</button>}
            <button className="link" onClick={async () => { await db.from('meal_plans').delete().eq('id', p.id); loadPlans() }}>Delete</button></span></div>)}
        {open === d && <AddFood foods={foods} onAdd={async (row) => { await db.from('meal_plans').insert({ ...row, plan_date: d }); loadPlans() }} />}
      </div>
    })}
    <h3 className="part">Shopping list for this week</h3>
    {Object.keys(agg).length === 0 && <p className="empty">Plan some meals and the list builds itself.</p>}
    {Object.entries(agg).map(([k, a]) => <label key={k} className="sub"><input type="checkbox" checked={!!got[k]} onChange={(e) => setGot({ ...got, [k]: e.target.checked })} />
      <span className={got[k] ? 'meta' : ''}>{a.name}: {amount(a.qty, a.label)}</span></label>)}
  </>
}

function Weight({ weights, meas, profile, load, today }) {
  const [f, setF] = useState({ date: today, kg: '' }), [m, setM] = useState({ date: today, name: '', cm: '' })
  const saveW = async (e) => {
    e.preventDefault()
    const kg = parseFloat(f.kg)
    if (!(kg > 0)) return
    const ex = weights.find((w) => w.log_date === f.date)
    if (ex) await db.from('weights').update({ kg }).eq('id', ex.id); else await db.from('weights').insert({ log_date: f.date, kg })
    setF({ ...f, kg: '' }); load()
  }
  const saveM = async (e) => {
    e.preventDefault()
    const cm = parseFloat(m.cm)
    if (!m.name.trim() || !(cm > 0)) return
    await db.from('measurements').insert({ log_date: m.date, name: m.name.trim(), cm })
    setM({ ...m, cm: '' }); load()
  }
  const rec = weights.filter((w) => w.log_date > addDays(today, -90))
  const goal = profile?.goal_weight ? +profile.goal_weight : null
  const first = rec[0] && d0(rec[0].log_date)
  const x = (s) => 10 + ((d0(s) - first) / 864e5 / Math.max(1, (d0(rec[rec.length - 1].log_date) - first) / 864e5)) * 280
  const vals = rec.map((w) => +w.kg).concat(goal ? [goal] : [])
  const lo = Math.min(...vals) - 0.5, hi = Math.max(...vals) + 0.5
  const y = (v) => 90 - ((v - lo) / (hi - lo)) * 80
  const avg = rec.map((w) => { const w7 = weights.filter((o) => o.log_date <= w.log_date && o.log_date > addDays(w.log_date, -7)); return [w.log_date, w7.reduce((s, o) => s + +o.kg, 0) / w7.length] })
  const start = weights[0] && +weights[0].kg, cur = weights.length ? +weights[weights.length - 1].kg : null
  const pct = goal && start !== goal && cur ? Math.max(0, Math.min(100, ((start - cur) / (start - goal)) * 100)) : null
  const names = [...new Set(meas.map((o) => o.name))]
  return <>
    <Sheet label="Log weight"><form className="card row" onSubmit={saveW}><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <input type="number" step="0.1" placeholder="Weight (kg)" value={f.kg} onChange={(e) => setF({ ...f, kg: e.target.value })} /><button className="primary">Save weight</button></form></Sheet>
    {goal && cur && <div className="card"><div className="row between"><strong>{cur} kg now</strong><span className="meta">goal {goal} kg · {Math.abs(r1(cur - goal)) < 0.1 ? 'reached' : `${r1(Math.abs(cur - goal))} kg to go`}</span></div>
      {pct !== null && <progress value={pct} max="100" />}</div>}
    {rec.length < 2 ? <p className="empty">Log your weight on a couple of days to see the chart.</p> :
      <><svg viewBox="0 0 300 100" className="line">
        {goal && <line x1="10" x2="290" y1={y(goal)} y2={y(goal)} stroke="var(--mint)" strokeDasharray="4 3" />}
        {rec.map((w) => <circle key={w.id} cx={x(w.log_date)} cy={y(+w.kg)} r="2.5" fill="var(--mute)" opacity=".6" />)}
        <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={avg.map(([s, v]) => `${x(s)},${y(v)}`).join(' ')} /></svg>
        <p className="meta">Dots are each weigh-in. The purple line is the 7-day average, which shows the real trend. Dashed green is your goal.</p></>}
    {weights.slice(-6).reverse().map((w) => <div key={w.id} className="row between sub2"><span>{w.log_date}: {w.kg} kg</span>
      <button className="link" onClick={async () => { await db.from('weights').delete().eq('id', w.id); load() }}>Delete</button></div>)}

    <h3 className="part">Body measurements</h3>
    <Sheet label="Add measurement" inline><form className="card row" onSubmit={saveM}><input type="date" value={m.date} onChange={(e) => setM({ ...m, date: e.target.value })} />
      <input list="mnames" className="grow" placeholder="Waist, Hips, Chest…" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} />
      <datalist id="mnames">{[...new Set([...names, 'Waist', 'Hips', 'Chest', 'Thigh', 'Arm'])].map((n) => <option key={n} value={n} />)}</datalist>
      <input type="number" step="0.1" placeholder="cm" value={m.cm} onChange={(e) => setM({ ...m, cm: e.target.value })} /><button className="primary">Save</button></form></Sheet>
    {names.map((n) => { const r = meas.filter((o) => o.name === n), a = +r[0].cm, b = +r[r.length - 1].cm
      return <div key={n} className="card row between"><strong>{n}</strong><span>{b} cm <small className="meta">{r.length > 1 ? `${b - a > 0 ? '+' : ''}${r1(b - a)} since ${r[0].log_date}` : 'first entry'}</small></span></div> })}
  </>
}

function Foods({ foods, load }) {
  const blank = { name: '', serving_label: '1 serving', kcal: '', protein: '', carbs: '', fat: '', fibre: '', sugar: '' }
  const [f, setF] = useState(blank)
  const add = async (e) => {
    e.preventDefault()
    if (!f.name.trim()) return
    await db.from('foods').insert({ name: f.name.trim(), serving_label: f.serving_label.trim() || '1 serving', ...Object.fromEntries(N.map((k) => [k, parseFloat(f[k]) || 0])) })
    setF(blank); load()
  }
  return <>
    <Sheet label="Add food"><form className="card form" onSubmit={add}>
      <div className="row"><input className="grow" placeholder="Food or recipe (e.g. Dal tadka)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input placeholder="Serving (e.g. 1 bowl)" value={f.serving_label} onChange={(e) => setF({ ...f, serving_label: e.target.value })} /></div>
      <div className="row">{N.map((k) => <input key={k} type="number" step="any" className="amt-in" placeholder={k === 'kcal' ? 'kcal' : k + ' (g)'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />)}</div>
      <small className="meta">Enter the numbers for one serving.</small>
      <button className="primary">Save food</button>
    </form></Sheet>
    {foods.length === 0 && <p className="empty">Your own foods appear first when you search.</p>}
    {foods.map((x) => <div key={x.id} className="card row between"><span>{x.name}<small className="meta"> {x.serving_label} · {Math.round(x.kcal)} kcal</small></span>
      <button className="link" onClick={async () => { await db.from('foods').delete().eq('id', x.id); load() }}>Delete</button></div>)}
  </>
}

function Targets({ profile, kg, T, load }) {
  const [f, setF] = useState({ height_cm: '', birth_year: '', sex: '', activity: 1.375, goal: 'maintain', rate: 0.5, goal_weight: '', ...(profile || {}) })
  useEffect(() => { if (profile) setF((o) => ({ ...o, ...profile })) }, [profile])
  const s = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    const row = { height_cm: +f.height_cm || null, birth_year: +f.birth_year || null, sex: f.sex || null, activity: +f.activity, goal: f.goal, rate: +f.rate, goal_weight: +f.goal_weight || null }
    if (profile) await db.from('body_profile').update(row).eq('user_id', profile.user_id); else await db.from('body_profile').insert(row)
    load()
  }
  return <>
    <form className="card form" onSubmit={save}>
      <div className="row"><input type="number" className="amt-in" placeholder="Height (cm)" value={f.height_cm ?? ''} onChange={s('height_cm')} />
        <input type="number" className="amt-in" placeholder="Birth year" value={f.birth_year ?? ''} onChange={s('birth_year')} />
        <select value={f.sex ?? ''} onChange={s('sex')}><option value="">Sex</option><option value="female">Female</option><option value="male">Male</option></select></div>
      <div className="row"><select value={f.activity} onChange={s('activity')}><option value="1.2">Mostly sitting</option><option value="1.375">Light activity</option><option value="1.55">Moderate activity</option><option value="1.725">Very active</option></select>
        <select value={f.goal} onChange={s('goal')}><option value="lose">Lose weight</option><option value="maintain">Maintain</option><option value="gain">Gain weight</option></select>
        {f.goal === 'lose' && <select value={f.rate} onChange={s('rate')}><option value="0.25">0.25 kg a week (gentle)</option><option value="0.5">0.5 kg a week</option></select>}
        <input type="number" step="0.1" className="amt-in" placeholder="Goal weight (kg)" value={f.goal_weight ?? ''} onChange={s('goal_weight')} /></div>
      <button className="primary">Save</button>
    </form>
    {!kg && <p className="empty">Log your weight in the Weight tab so targets can be worked out.</p>}
    {T && <div className="card"><strong>About {T.kcal} kcal a day</strong>
      <small className="meta">Protein {T.protein} g · Carbs {T.carbs} g · Fat {T.fat} g · Fibre {T.fibre} g</small>
      <small className="meta">Resting needs about {T.bmr} kcal; with your activity about {T.tdee} kcal a day.{T.floored && ' The target was raised to a safe minimum.'}</small></div>}
    <p className="meta">This is a rough estimate from a standard formula, not medical advice. A doctor or dietitian can give you a plan that fits you, especially if you have a health condition.</p>
  </>
}
