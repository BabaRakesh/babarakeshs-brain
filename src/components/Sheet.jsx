import { useState } from 'react'

// A pop-up sheet for add forms. Closes itself when a form inside is submitted.
// fab (default): floating + button. inline: a small button in the page flow.
export default function Sheet({ label, inline, children }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {inline
        ? <button className="chip" onClick={() => setOpen(true)}>+ {label.replace(/^Add /, '')}</button>
        : <button className="fab" onClick={() => setOpen(true)} aria-label={label} title={label}>+</button>}
      {open && (
        <div className="scrim" onClick={() => setOpen(false)}>
          <div className="sheet" role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}
            onSubmit={() => setTimeout(() => setOpen(false), 0)}>
            <div className="sheet-bar"><strong>{label}</strong><button className="link" onClick={() => setOpen(false)}>Close</button></div>
            {children}
          </div>
        </div>
      )}
    </>
  )
}
