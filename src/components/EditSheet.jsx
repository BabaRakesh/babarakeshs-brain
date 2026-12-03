import { useState } from 'react'

// Generic edit pop-up. fields: [{ k, label, type?, options?, show?, resets? }]
// options: [[value, label], ...] or (form) => [...]. show: (form) => boolean.
export default function EditSheet({ title, fields, initial, onSave, onClose }) {
  const [f, setF] = useState(initial)
  const set = (fd) => (e) => {
    const n = { ...f, [fd.k]: e.target.value }
    ;(fd.resets || []).forEach((r) => (n[r] = ''))
    setF(n)
  }
  return (
    <div className="scrim" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => { e.preventDefault(); await onSave(f); onClose() }}>
        <div className="sheet-bar"><strong>{title}</strong><button type="button" className="link" onClick={onClose}>Close</button></div>
        {fields.map((fd) => {
          if (fd.show && !fd.show(f)) return null
          const opts = typeof fd.options === 'function' ? fd.options(f) : fd.options
          const v = f[fd.k] ?? ''
          return (
            <label key={fd.k}>{fd.label}
              {fd.type === 'textarea' ? <textarea rows="3" value={v} onChange={set(fd)} />
                : fd.type === 'select' ? <select value={v} onChange={set(fd)}>{opts.map(([val, l]) => <option key={val} value={val}>{l}</option>)}</select>
                : <input type={fd.type || 'text'} step={fd.type === 'number' ? 'any' : undefined} value={v} onChange={set(fd)} />}
            </label>
          )
        })}
        <button className="primary">Save changes</button>
      </form>
    </div>
  )
}
