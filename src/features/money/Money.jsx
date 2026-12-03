import { useEffect, useState } from 'react'
import EditSheet from '../../components/EditSheet'
import Sheet from '../../components/Sheet'
import { supabase as db } from '../../supabase'
import { fmt } from '../../lib/dates'
import { addDays } from '../../lib/habitStats'
import { parseCSV, toCSV } from '../../lib/csv'

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
const TABS = ['Transactions', 'Overview', 'Plan', 'Setup', 'Import']
const ym = (s) => s.slice(0, 7)
const addMonths = (m, k) => { const [y, mo] = m.split('-').map(Number); return fmt(new Date(y, mo - 1 + k, 1)).slice(0, 7) }
const monthName = (m, o = { month: 'long', year: 'numeric' }) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleString('en', o) }
const nextRec = (d, r) => {
  if (r.freq === 'weekly') return addDays(d, 7)
  const [y, m] = d.split('-').map(Number)
  return fmt(new Date(y, m, Math.min(r.dom || 1, new Date(y, m + 1, 0).getDate())))
}
// load every row, 1000 at a time (the API caps each request)
const all = async (q) => { let out = [], from = 0; for (;;) { const { data } = await q().range(from, from + 999); out = out.concat(data || []); if (!data || data.length < 1000) break; from += 1000 } return out }

export default function Money() {
  const today = fmt(new Date())
  const [tab, setTab] = useState('Transactions')
  const [allAccounts, setAccounts] = useState([]), [cats, setCats] = useState([]), [txns, setTxns] = useState([])
  const [budgets, setBudgets] = useState([]), [recs, setRecs] = useState([]), [goals, setGoals] = useState([])
  const [month, setMonth] = useState(ym(today))

  const load = async () => {
    const [a, c, t, b, r, g] = await Promise.all([
      db.from('accounts').select('*').order('created_at'),
      db.from('categories').select('*').order('name'),
      all(() => db.from('transactions').select('*').order('txn_date', { ascending: false }).order('created_at', { ascending: false })),
      db.from('budgets').select('*'),
      db.from('recurring').select('*').order('created_at'),
      db.from('goals').select('id,name,target_amount').order('name'),
    ])
    setAccounts(a.data || []); setCats(c.data || []); setTxns(t); setBudgets(b.data || []); setRecs(r.data || []); setGoals(g.data || [])
  }
  // create any recurring transactions that have come due, then load
  useEffect(() => {
    (async () => {
      const { data } = await db.from('recurring').select('*').eq('active', true).lte('next_date', today)
      for (const r of data || []) {
        let d = r.next_date, n = 0
        const rows = []
        while (d <= today && n++ < 60) {
          rows.push({ txn_date: d, kind: r.kind, amount: r.amount, account_id: r.account_id, category_id: r.category_id, note: r.note, recurring_id: r.id })
          d = nextRec(d, r)
        }
        await db.from('transactions').insert(rows)
        await db.from('recurring').update({ next_date: d }).eq('id', r.id)
      }
      load()
    })()
  }, [])

  const accounts = allAccounts.filter((a) => !a.archived)
  const label = (id) => {
    const c = cats.find((x) => x.id === id)
    if (!c) return ''
    const p = cats.find((x) => x.id === c.parent_id)
    return p ? p.name + ' › ' + c.name : c.name
  }
  const P = { accounts, allAccounts, cats, txns, budgets, recs, goals, month, setMonth, load, label, today }
  return (
    <section>
      <header className="bar"><h2>Money</h2>
        <div className="seg">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      </header>
      {tab === 'Transactions' && <Txns {...P} />}
      {tab === 'Overview' && <Overview {...P} />}
      {tab === 'Plan' && <Plan {...P} />}
      {tab === 'Setup' && <Setup {...P} />}
      {tab === 'Import' && <Import {...P} />}
    </section>
  )
}

function MonthNav({ month, setMonth }) {
  return <div className="bar"><button className="chip" onClick={() => setMonth(addMonths(month, -1))}>‹</button><strong>{monthName(month)}</strong>
    <button className="chip" onClick={() => setMonth(addMonths(month, 1))}>›</button></div>
}
const Select = ({ value, onChange, children, ...r }) => <select value={value} onChange={onChange} {...r}>{children}</select>

function Txns({ accounts, allAccounts, cats, txns, goals, label, load, today }) {
  const [f, setF] = useState({ kind: 'expense', amount: '', txn_date: today, account_id: '', to_account_id: '', category_id: '', goal_id: '', note: '' })
  const [lim, setLim] = useState(40), [ed, setEd] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const nm = (id) => allAccounts.find((a) => a.id === id)?.name || ''
  const opts = cats.filter((c) => c.kind === f.kind).sort((a, b) => label(a.id).localeCompare(label(b.id)))
  const add = async (e) => {
    e.preventDefault()
    const amt = parseFloat(f.amount), acc = f.account_id || accounts[0]?.id
    if (!(amt > 0) || !acc) return
    await db.from('transactions').insert({
      txn_date: f.txn_date, kind: f.kind, amount: amt, account_id: acc,
      to_account_id: f.kind === 'transfer' ? f.to_account_id || null : null,
      category_id: ['expense', 'income'].includes(f.kind) ? f.category_id || null : null,
      goal_id: f.kind === 'saving' ? f.goal_id || null : null, note: f.note.trim() || null,
    })
    setF({ ...f, amount: '', note: '', account_id: acc }); load()
  }
  if (accounts.length === 0) return <p className="empty">Add an account first in the Setup tab (for example Bank, Cash, UPI).</p>
  return <>
    <Sheet label="Add transaction"><form className="card form" onSubmit={add}>
      <div className="row">{['expense', 'income', 'transfer', 'saving'].map((k) =>
        <button type="button" key={k} className={f.kind === k ? 'chip on' : 'chip'} onClick={() => setF({ ...f, kind: k, category_id: '' })}>{k}</button>)}</div>
      <div className="row">
        <input type="number" step="0.01" min="0" placeholder="Amount (₹)" value={f.amount} onChange={set('amount')} />
        <input type="date" value={f.txn_date} onChange={set('txn_date')} />
        <Select value={f.account_id || accounts[0].id} onChange={set('account_id')}>{accounts.map((a) => <option key={a.id} value={a.id}>{f.kind === 'transfer' ? 'From ' : ''}{a.name}</option>)}</Select>
        {f.kind === 'transfer' && <Select value={f.to_account_id} onChange={set('to_account_id')}><option value="">To account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}
        {['expense', 'income'].includes(f.kind) && <Select value={f.category_id} onChange={set('category_id')}><option value="">No category</option>{opts.map((c) => <option key={c.id} value={c.id}>{label(c.id)}</option>)}</Select>}
        {f.kind === 'saving' && <Select value={f.goal_id} onChange={set('goal_id')}><option value="">Which goal?</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>}
      </div>
      <input placeholder="Note (optional)" value={f.note} onChange={set('note')} />
      <button className="primary">Add {f.kind}</button>
    </form></Sheet>
    {txns.length === 0 && <p className="empty">No transactions yet. Add one above, or import a bank statement.</p>}
    {txns.slice(0, lim).map((t) => (
      <div key={t.id} className="card row between">
        <span><strong>{t.note || label(t.category_id) || t.kind}</strong>
          <small className="meta"> {t.txn_date} · {nm(t.account_id)}{t.kind === 'transfer' ? ` → ${nm(t.to_account_id)}` : ''}{t.note && t.category_id ? ` · ${label(t.category_id)}` : ''}</small></span>
        <span className="row"><b className={`amt ${t.kind}`}>{t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : ''}{inr(t.amount)}</b>
          <button className="link" onClick={() => setEd(t)}>Edit</button><button className="link" onClick={async () => { await db.from('transactions').delete().eq('id', t.id); load() }}>Delete</button></span>
      </div>
    ))}
    {txns.length > lim && <button className="link" onClick={() => setLim(lim + 60)}>Show more</button>}
    {ed && <EditSheet title={`Edit ${ed.kind}`} onClose={() => setEd(null)}
      initial={{ txn_date: ed.txn_date, amount: ed.amount, note: ed.note || '', account_id: ed.account_id, to_account_id: ed.to_account_id || '', category_id: ed.category_id || '', goal_id: ed.goal_id || '' }}
      fields={[
        { k: 'amount', label: 'Amount (₹)', type: 'number' }, { k: 'txn_date', label: 'Date', type: 'date' }, { k: 'note', label: 'Note' },
        { k: 'account_id', label: ed.kind === 'transfer' ? 'From account' : 'Account', type: 'select', options: allAccounts.map((a) => [a.id, a.name]) },
        { k: 'to_account_id', label: 'To account', type: 'select', show: () => ed.kind === 'transfer', options: [['', '(none)'], ...allAccounts.map((a) => [a.id, a.name])] },
        { k: 'category_id', label: 'Category', type: 'select', show: () => ['expense', 'income'].includes(ed.kind), options: [['', 'No category'], ...cats.filter((c) => c.kind === ed.kind).map((c) => [c.id, label(c.id)])] },
        { k: 'goal_id', label: 'Goal', type: 'select', show: () => ed.kind === 'saving', options: [['', '(none)'], ...goals.map((g) => [g.id, g.name])] },
      ]}
      onSave={async (v) => { const amt = parseFloat(v.amount); if (!(amt > 0)) return
        await db.from('transactions').update({ amount: amt, txn_date: v.txn_date || ed.txn_date, note: v.note.trim() || null, account_id: v.account_id,
          to_account_id: ed.kind === 'transfer' ? v.to_account_id || null : null, category_id: ['expense', 'income'].includes(ed.kind) ? v.category_id || null : null,
          goal_id: ed.kind === 'saving' ? v.goal_id || null : null }).eq('id', ed.id); load() }} />}
  </>
}

function Overview({ allAccounts, cats, txns, month, setMonth }) {
  const sum = (m, k) => txns.filter((t) => ym(t.txn_date) === m && t.kind === k).reduce((s, t) => s + +t.amount, 0)
  const inc = sum(month, 'income'), exp = sum(month, 'expense'), sav = sum(month, 'saving')
  const spend = {}
  txns.filter((t) => ym(t.txn_date) === month && t.kind === 'expense').forEach((t) => {
    const c = cats.find((x) => x.id === t.category_id), top = c ? c.parent_id || c.id : 'none'
    const s = (spend[top] ||= { total: 0, subs: {} })
    s.total += +t.amount
    const k = c?.parent_id ? c.id : 'self'
    s.subs[k] = (s.subs[k] || 0) + +t.amount
  })
  const rows = Object.entries(spend).sort((a, b) => b[1].total - a[1].total)
  const nameOf = (id) => (id === 'none' ? 'Uncategorised' : cats.find((c) => c.id === id)?.name || '?')
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5))
  const data = months.map((m) => [m, sum(m, 'income'), sum(m, 'expense')])
  const max = Math.max(1, ...data.flatMap((d) => [d[1], d[2]]))
  const bal = (a) => +a.opening_balance + txns.reduce((s, t) => {
    const x = +t.amount
    if (t.account_id === a.id) s += t.kind === 'income' ? x : -x
    if (t.kind === 'transfer' && t.to_account_id === a.id) s += x
    return s
  }, 0)
  return <>
    <MonthNav month={month} setMonth={setMonth} />
    <div className="card"><div className="row between"><span>Income</span><b className="amt income">{inr(inc)}</b></div>
      <div className="row between"><span>Spent</span><b className="amt expense">{inr(exp)}</b></div>
      <div className="row between"><span>Put into goals</span><b className="amt saving">{inr(sav)}</b></div>
      <div className="row between"><span>Left over</span><b>{inr(inc - exp - sav)}</b></div></div>

    <h3 className="part">Spending by category</h3>
    {rows.length === 0 && <p className="empty">No spending this month.</p>}
    {rows.map(([id, s]) => (
      <div key={id}>
        <div className="hbar"><span>{nameOf(id)}</span><div><i style={{ width: `${(s.total / rows[0][1].total) * 100}%`, background: 'var(--accent)' }} /></div><small>{inr(s.total)}</small></div>
        {Object.entries(s.subs).filter(([k]) => k !== 'self' || Object.keys(s.subs).length > 1).map(([k, v]) =>
          <div key={k} className="meta sub2">{k === 'self' ? 'Other' : nameOf(k)}: {inr(v)}</div>)}
      </div>
    ))}

    <h3 className="part">Last 6 months</h3>
    <div className="trend">{data.map(([m, i, e]) => (
      <div key={m}><div className="tbars"><i title={inr(i)} style={{ height: `${(i / max) * 100}%`, background: 'var(--mint)' }} /><i title={inr(e)} style={{ height: `${(e / max) * 100}%`, background: 'var(--q1)' }} /></div><small>{monthName(m, { month: 'short' })}</small></div>
    ))}</div>
    <p className="meta">Green is income, coral is spending.</p>

    <h3 className="part">Account balances</h3>
    {allAccounts.filter((a) => !a.archived).map((a) => <div key={a.id} className="card row between"><span>{a.name}</span><b>{inr(bal(a))}</b></div>)}
  </>
}

function Plan({ cats, txns, budgets, goals, month, setMonth, load }) {
  const tops = cats.filter((c) => !c.parent_id && c.kind === 'expense')
  const spent = (id) => txns.filter((t) => t.kind === 'expense' && ym(t.txn_date) === month && (() => { const c = cats.find((x) => x.id === t.category_id); return c && (c.id === id || c.parent_id === id) })()).reduce((s, t) => s + +t.amount, 0)
  const saveBudget = async (id, v) => {
    const ex = budgets.find((b) => b.category_id === id), n = parseFloat(v)
    if (!(n > 0)) { if (ex) await db.from('budgets').delete().eq('id', ex.id) }
    else if (ex) await db.from('budgets').update({ monthly_amount: n }).eq('id', ex.id)
    else await db.from('budgets').insert({ category_id: id, monthly_amount: n })
    load()
  }
  const saved = (id) => txns.filter((t) => t.kind === 'saving' && t.goal_id === id).reduce((s, t) => s + +t.amount, 0)
  return <>
    <MonthNav month={month} setMonth={setMonth} />
    <h3 className="part">Monthly budgets</h3>
    {tops.length === 0 && <p className="empty">Add expense categories in Setup, then set budgets here.</p>}
    {tops.map((c) => {
      const b = budgets.find((x) => x.category_id === c.id), s = spent(c.id), r = b ? s / b.monthly_amount : 0
      return <div key={c.id} className="card">
        <div className="row between"><strong>{c.name}</strong>
          <input key={b?.monthly_amount} type="number" min="0" className="amt-in" placeholder="Budget ₹" defaultValue={b?.monthly_amount} onBlur={(e) => saveBudget(c.id, e.target.value)} /></div>
        {b && <><progress className={r > 1 ? 'over' : ''} value={Math.min(s, b.monthly_amount)} max={b.monthly_amount} />
          <small className="meta">{inr(s)} of {inr(b.monthly_amount)}{r > 1 ? ` · over by ${inr(s - b.monthly_amount)}` : ` · ${inr(b.monthly_amount - s)} left`}</small></>}
      </div>
    })}
    <h3 className="part">Savings goals</h3>
    {goals.length === 0 && <p className="empty">Create goals in the Habits section, then set a target amount here.</p>}
    {goals.map((g) => (
      <div key={g.id} className="card">
        <div className="row between"><strong>{g.name}</strong>
          <input key={g.target_amount} type="number" min="0" className="amt-in" placeholder="Target ₹" defaultValue={g.target_amount}
            onBlur={async (e) => { await db.from('goals').update({ target_amount: parseFloat(e.target.value) || null }).eq('id', g.id); load() }} /></div>
        {g.target_amount > 0 && <><progress value={Math.min(saved(g.id), g.target_amount)} max={g.target_amount} />
          <small className="meta">{inr(saved(g.id))} saved of {inr(g.target_amount)}</small></>}
      </div>
    ))}
  </>
}

function Setup({ accounts, cats, recs, label, load, today }) {
  const [a, setA] = useState({ name: '', bal: '' }), [c, setC] = useState({ name: '', kind: 'expense', parent: '' })
  const [r, setR] = useState({ kind: 'expense', amount: '', account_id: '', category_id: '', note: '', freq: 'monthly', next_date: today })
  const addAcc = async (e) => { e.preventDefault(); if (!a.name.trim()) return; await db.from('accounts').insert({ name: a.name.trim(), opening_balance: parseFloat(a.bal) || 0 }); setA({ name: '', bal: '' }); load() }
  const addCat = async (e) => { e.preventDefault(); if (!c.name.trim()) return; await db.from('categories').insert({ name: c.name.trim(), kind: c.kind, parent_id: c.parent || null }); setC({ ...c, name: '' }); load() }
  const addRec = async (e) => {
    e.preventDefault()
    const amt = parseFloat(r.amount), acc = r.account_id || accounts[0]?.id
    if (!(amt > 0) || !acc) return
    await db.from('recurring').insert({ kind: r.kind, amount: amt, account_id: acc, category_id: r.category_id || null, note: r.note.trim() || null, freq: r.freq, dom: +r.next_date.slice(8), next_date: r.next_date })
    setR({ ...r, amount: '', note: '' }); load()
  }
  const tops = cats.filter((x) => !x.parent_id)
  return <>
    <h3 className="part">Accounts</h3>
    <Sheet label="Add account" inline><form className="card row" onSubmit={addAcc}>
      <input className="grow" placeholder="Name (Bank, Cash, UPI, Card)" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} />
      <input type="number" placeholder="Opening balance ₹" value={a.bal} onChange={(e) => setA({ ...a, bal: e.target.value })} />
      <button className="primary">Add</button></form></Sheet>
    {accounts.map((x) => <div key={x.id} className="card row between"><span>{x.name} <small className="meta">opened with {inr(x.opening_balance)}</small></span>
      <button className="link" onClick={async () => { if (window.confirm('Archive this account? Its history is kept.')) { await db.from('accounts').update({ archived: true }).eq('id', x.id); load() } }}>Archive</button></div>)}

    <h3 className="part">Categories</h3>
    <Sheet label="Add category" inline><form className="card row" onSubmit={addCat}>
      <input className="grow" placeholder="New category (Food, Rent…)" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
      <Select value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value, parent: '' })}><option value="expense">Expense</option><option value="income">Income</option></Select>
      <Select value={c.parent} onChange={(e) => setC({ ...c, parent: e.target.value })}><option value="">Top level</option>{tops.filter((x) => x.kind === c.kind).map((x) => <option key={x.id} value={x.id}>Inside {x.name}</option>)}</Select>
      <button className="primary">Add</button></form></Sheet>
    {tops.map((p) => <div key={p.id} className="card">
      <div className="row between"><strong>{p.name} <small className="meta">{p.kind}</small></strong>
        <button className="link" onClick={async () => { if (window.confirm('Delete this category and its subcategories? Transactions stay, uncategorised.')) { await db.from('categories').delete().eq('id', p.id); load() } }}>Delete</button></div>
      {cats.filter((x) => x.parent_id === p.id).map((s) => <div key={s.id} className="row between sub2"><span>{s.name}</span>
        <button className="link" onClick={async () => { await db.from('categories').delete().eq('id', s.id); load() }}>Delete</button></div>)}</div>)}

    <h3 className="part">Recurring</h3>
    {accounts.length === 0 ? <p className="empty">Add an account first.</p> : <Sheet label="Add recurring" inline><form className="card form" onSubmit={addRec}>
      <div className="row">
        <Select value={r.kind} onChange={(e) => setR({ ...r, kind: e.target.value, category_id: '' })}><option value="expense">Expense</option><option value="income">Income</option></Select>
        <input type="number" min="0" placeholder="Amount ₹" value={r.amount} onChange={(e) => setR({ ...r, amount: e.target.value })} />
        <Select value={r.account_id || accounts[0].id} onChange={(e) => setR({ ...r, account_id: e.target.value })}>{accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Select value={r.category_id} onChange={(e) => setR({ ...r, category_id: e.target.value })}><option value="">No category</option>{cats.filter((x) => x.kind === r.kind).map((x) => <option key={x.id} value={x.id}>{label(x.id)}</option>)}</Select>
      </div>
      <div className="row">
        <Select value={r.freq} onChange={(e) => setR({ ...r, freq: e.target.value })}><option value="monthly">Monthly</option><option value="weekly">Weekly</option></Select>
        <input type="date" value={r.next_date} onChange={(e) => setR({ ...r, next_date: e.target.value })} title="First date" />
        <input className="grow" placeholder="Note (Rent, Netflix…)" value={r.note} onChange={(e) => setR({ ...r, note: e.target.value })} />
        <button className="primary">Add recurring</button></div>
    </form></Sheet>}
    {recs.map((x) => <div key={x.id} className="card row between"><span><strong>{x.note || label(x.category_id) || x.kind}</strong> <small className="meta">{inr(x.amount)} {x.freq}, next {x.next_date}{x.active ? '' : ' (stopped)'}</small></span>
      <span className="row"><button className="link" onClick={async () => { await db.from('recurring').update({ active: !x.active }).eq('id', x.id); load() }}>{x.active ? 'Stop' : 'Resume'}</button>
        <button className="link" onClick={async () => { await db.from('recurring').delete().eq('id', x.id); load() }}>Delete</button></span></div>)}
  </>
}

const MN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
function Import({ accounts, allAccounts, cats, txns, goals, load }) {
  const [rows, setRows] = useState([]), [hdr, setHdr] = useState(true), [msg, setMsg] = useState('')
  const [m, setM] = useState({ acc: '', date: '', desc: '', amt: '', debit: '', credit: '', mode: 'signed', fmt: 'DMY', flip: false })
  const head = rows[0] || [], body = hdr ? rows.slice(1) : rows
  const sm = (k) => (e) => setM({ ...m, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n }
  const pd = (v) => {
    const p = String(v || '').trim().split(/[\/\-. ]+/).filter(Boolean).map((x) => (isNaN(+x) ? MN.indexOf(x.slice(0, 3).toLowerCase()) + 1 : +x))
    if (p.length < 3) return null
    const [d, mo, y] = m.fmt === 'DMY' ? p : m.fmt === 'MDY' ? [p[1], p[0], p[2]] : [p[2], p[1], p[0]]
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null
    return `${y < 100 ? y + 2000 : y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  const toTxn = (r) => {
    const date = pd(r[m.date])
    if (!date) return null
    let amt = m.mode === 'signed' ? num(r[m.amt]) : num(r[m.credit]) - num(r[m.debit])
    if (m.flip) amt = -amt
    if (!amt) return null
    return { txn_date: date, kind: amt < 0 ? 'expense' : 'income', amount: Math.abs(amt), account_id: m.acc || accounts[0]?.id, note: (r[m.desc] || '').trim().slice(0, 200) || null }
  }
  const ready = m.date !== '' && (m.mode === 'signed' ? m.amt !== '' : m.debit !== '' || m.credit !== '') && accounts.length > 0
  const key = (t) => [t.txn_date, +t.amount, t.kind, t.account_id, t.note || ''].join('|')
  const run = async () => {
    const have = new Set(txns.map(key))
    const out = []; let bad = 0, dup = 0
    body.forEach((r) => { const t = toTxn(r); if (!t) bad++; else if (have.has(key(t))) dup++; else out.push(t) })
    for (let i = 0; i < out.length; i += 500) await db.from('transactions').insert(out.slice(i, i + 500))
    setMsg(`Imported ${out.length}. Skipped ${dup} already in your data and ${bad} unreadable rows.`); setRows([]); load()
  }
  const exportCSV = () => {
    const nm = (id) => allAccounts.find((a) => a.id === id)?.name || ''
    const cat = (id) => { const c = cats.find((x) => x.id === id), p = c && cats.find((x) => x.id === c.parent_id); return [p ? p.name : c?.name || '', p ? c.name : ''] }
    const out = [['date', 'type', 'amount', 'account', 'to_account', 'category', 'subcategory', 'goal', 'note'],
      ...txns.map((t) => [t.txn_date, t.kind, t.amount, nm(t.account_id), nm(t.to_account_id), ...cat(t.category_id), goals.find((g) => g.id === t.goal_id)?.name || '', t.note])]
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([toCSV(out)], { type: 'text/csv' })); a.download = `money-${fmt(new Date())}.csv`; a.click()
  }
  const cols = head.map((h, i) => <option key={i} value={i}>{hdr ? h || `Column ${i + 1}` : `Column ${i + 1}`}</option>)
  const pick = (k, ph) => <Select value={m[k]} onChange={sm(k)}><option value="">{ph}</option>{cols}</Select>
  return <>
    <h3 className="part">Import a bank statement</h3>
    {accounts.length === 0 ? <p className="empty">Add an account first in Setup.</p> : <div className="card form">
      <p className="meta">Download a CSV statement from your bank or UPI app. Re-importing the same file is safe: rows you already have are skipped.</p>
      <div className="row"><Select value={m.acc || accounts[0].id} onChange={sm('acc')}>{accounts.map((a) => <option key={a.id} value={a.id}>Into {a.name}</option>)}</Select>
        <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files[0]; if (f) { setRows(parseCSV((await f.text()).replace(/^\uFEFF/, ''))); setMsg('') } }} /></div>
      {rows.length > 0 && <>
        <label className="row"><input type="checkbox" checked={hdr} onChange={(e) => setHdr(e.target.checked)} /> First row is a header</label>
        <div className="row">{pick('date', 'Date column')}
          <Select value={m.fmt} onChange={sm('fmt')}><option value="DMY">DD/MM/YYYY</option><option value="MDY">MM/DD/YYYY</option><option value="YMD">YYYY-MM-DD</option></Select>
          {pick('desc', 'Description column')}</div>
        <div className="row"><Select value={m.mode} onChange={sm('mode')}><option value="signed">One amount column</option><option value="split">Separate debit and credit columns</option></Select>
          {m.mode === 'signed' ? <>{pick('amt', 'Amount column')}<label className="row"><input type="checkbox" checked={m.flip} onChange={sm('flip')} /> Positive means spending</label></> : <>{pick('debit', 'Debit column')}{pick('credit', 'Credit column')}</>}</div>
        {ready && <>
          <small className="meta">Preview ({body.length} rows):</small>
          {body.slice(0, 4).map((r, i) => { const t = toTxn(r); return <div key={i} className="meta">{t ? `${t.txn_date} · ${t.kind} · ${inr(t.amount)} · ${t.note || ''}` : 'Unreadable row, will be skipped'}</div> })}
          <button className="primary" onClick={run}>Import {body.length} rows</button></>}
      </>}
      {msg && <strong>{msg}</strong>}
    </div>}
    <h3 className="part">Export</h3>
    <div className="card row between"><span>All transactions as a CSV with names, ready for Excel, Sheets, or Python.</span><button className="primary" onClick={exportCSV}>Export CSV</button></div>
  </>
}
