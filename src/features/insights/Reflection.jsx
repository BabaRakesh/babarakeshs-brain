import { useEffect, useState } from 'react'
import { supabase as db } from '../../supabase'
import EditSheet from '../../components/EditSheet'
import Icon from '../../components/Icon'

export const getReview = async (ms) => (await db.from('monthly_reviews').select('*').eq('month_start', ms).maybeSingle()).data
const monthName = (ms) => new Date(ms + 'T00:00:00').toLocaleDateString('en', { month: 'long', year: 'numeric' })

export function ReflectionSheet({ ms, existing, onClose, onSaved }) {
  return (
    <EditSheet title={`Reflect on ${monthName(ms)}`} onClose={onClose}
      initial={{ went_well: existing?.went_well || '', to_change: existing?.to_change || '', word: existing?.word || '' }}
      fields={[{ k: 'went_well', label: 'What went well this month?', type: 'textarea' }, { k: 'to_change', label: 'What do you want to change?', type: 'textarea' }, { k: 'word', label: 'One word for the month' }]}
      onSave={async (v) => {
        const row = { went_well: v.went_well.trim() || null, to_change: v.to_change.trim() || null, word: v.word.trim() || null }
        if (existing) await db.from('monthly_reviews').update(row).eq('id', existing.id); else await db.from('monthly_reviews').insert({ month_start: ms, ...row })
        onSaved?.()
      }} />
  )
}

// Planner card in the first days of a month, until last month's reflection is written
export function ReflectionPrompt({ today }) {
  const [rev, setRev] = useState(undefined), [open, setOpen] = useState(false)
  const d = new Date(today + 'T00:00:00'), pm = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  const ms = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}-01`
  const load = () => getReview(ms).then((r) => setRev(r || null))
  useEffect(() => { if (d.getDate() <= 7) load() }, [])
  if (d.getDate() > 7 || rev === undefined || rev) return null
  return (
    <>
      <button className="card day-card" onClick={() => setOpen(true)}>
        <span className="ic"><Icon name="pen" size={22} /></span>
        <span className="t"><strong>Reflect on {pm.toLocaleDateString('en', { month: 'long' })}</strong><small className="meta">A few quiet minutes to look back</small></span><b>Start</b>
      </button>
      {open && <ReflectionSheet ms={ms} onClose={() => setOpen(false)} onSaved={load} />}
    </>
  )
}
