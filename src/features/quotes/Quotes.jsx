import { useEffect, useState } from 'react'
import Sheet from '../../components/Sheet'
import EditSheet from '../../components/EditSheet'
import { supabase as db } from '../../supabase'
import { QuoteCard, Reader } from './quoteKit'

const clean = (s) => s.trim().replace(/^["“”']+|["“”']+$/g, '')
// "quote text — Author" (em dash, en dash or ~) or just the text
const parse = (line) => { const m = line.match(/^(.*?)\s+[—–~]\s+(.+)$/); return m ? { text: clean(m[1]), author: m[2].trim() } : { text: clean(line) } }
const toThemes = (s) => s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)

export default function Quotes() {
  const [qs, setQs] = useState([]), [filter, setFilter] = useState('all'), [open, setOpen] = useState(null), [ed, setEd] = useState(null)
  const [tab, setTab] = useState('One'), [f, setF] = useState({ text: '', author: '', source: '', themes: '' }), [bulk, setBulk] = useState(''), [msg, setMsg] = useState('')

  const load = async () => {
    let out = [], from = 0
    for (;;) {
      const { data } = await db.from('quotes').select('*').order('created_at', { ascending: false }).range(from, from + 999)
      out = out.concat(data || [])
      if (!data || data.length < 1000) break
      from += 1000
    }
    setQs(out)
  }
  useEffect(() => { load() }, [])

  const themes = [...new Set(qs.flatMap((q) => q.themes || []))].sort()
  const shown = filter === 'all' ? qs : filter === 'fav' ? qs.filter((q) => q.favorite) : qs.filter((q) => (q.themes || []).includes(filter))
  const patch = async (q, p) => { await db.from('quotes').update(p).eq('id', q.id); load() }

  const addOne = async (e) => {
    e.preventDefault()
    if (!f.text.trim()) return
    await db.from('quotes').insert({ text: clean(f.text), author: f.author.trim() || null, source: f.source.trim() || null, themes: toThemes(f.themes) })
    setF({ text: '', author: '', source: '', themes: '' }); setMsg(''); load()
  }
  const addMany = async (e) => {
    e.preventDefault()
    const have = new Set(qs.map((q) => q.text.trim().toLowerCase()))
    const rows = bulk.split('\n').map((l) => l.trim()).filter(Boolean).map(parse).filter((r) => r.text)
    const fresh = rows.filter((r) => { const k = r.text.toLowerCase(); if (have.has(k)) return false; have.add(k); return true })
    for (let i = 0; i < fresh.length; i += 200) await db.from('quotes').insert(fresh.slice(i, i + 200))
    setMsg(`Added ${fresh.length} quote${fresh.length === 1 ? '' : 's'}${rows.length - fresh.length ? `, skipped ${rows.length - fresh.length} already saved` : ''}.`)
    setBulk(''); load()
  }

  return (
    <section>
      <header className="bar"><h2>Quotes</h2><span className="meta">{qs.length} saved · {qs.filter((q) => q.in_rotation).length} in rotation</span></header>
      <div className="row tagbar">
        <button className={filter === 'all' ? 'chip on' : 'chip'} onClick={() => setFilter('all')}>All</button>
        <button className={filter === 'fav' ? 'chip on' : 'chip'} onClick={() => setFilter('fav')}>♥ Favourites</button>
        {themes.map((t) => <button key={t} className={filter === t ? 'chip on' : 'chip'} onClick={() => setFilter(t)}>{t}</button>)}
      </div>
      {msg && <p className="meta">{msg}</p>}
      {qs.length === 0 && <div className="empty">Your collection starts here.<br />Tap + to add your first quote, or paste a whole list at once.</div>}
      {qs.length > 0 && shown.length === 0 && <p className="empty">Nothing here yet.</p>}
      <div className="qgrid">{shown.map((q, i) => <QuoteCard key={q.id} q={q} onClick={() => setOpen(i)} />)}</div>

      {open !== null && <Reader list={shown} index={open} onClose={() => setOpen(null)}
        onFav={(q) => patch(q, { favorite: !q.favorite })} onRot={(q) => patch(q, { in_rotation: !q.in_rotation })}
        onEdit={(q) => { setEd(q) }} onDelete={async (q) => { if (window.confirm('Delete this quote?')) { await db.from('quotes').delete().eq('id', q.id); load() } }} />}

      {ed && <EditSheet title="Edit quote" onClose={() => setEd(null)}
        initial={{ text: ed.text, author: ed.author || '', source: ed.source || '', themes: (ed.themes || []).join(', ') }}
        fields={[{ k: 'text', label: 'Quote', type: 'textarea' }, { k: 'author', label: 'Author' }, { k: 'source', label: 'Source (book, speech, person)' }, { k: 'themes', label: 'Themes (comma separated)' }]}
        onSave={async (v) => { if (v.text.trim()) await db.from('quotes').update({ text: clean(v.text), author: v.author.trim() || null, source: v.source.trim() || null, themes: toThemes(v.themes) }).eq('id', ed.id); load() }} />}

      <Sheet label="Add quote">
        <div className="seg">{['One', 'Paste many'].map((t) => <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
        {tab === 'One' ? (
          <form className="card form" onSubmit={addOne}>
            <textarea rows="3" placeholder="The quote" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
            <input placeholder="Author" value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} />
            <input placeholder="Source (book, speech, person you heard it from)" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
            <input placeholder="Themes, comma separated (courage, calm)" value={f.themes} onChange={(e) => setF({ ...f, themes: e.target.value })} />
            <button className="primary">Add quote</button>
          </form>
        ) : (
          <form className="card form" onSubmit={addMany}>
            <small className="meta">One quote per line. To add an author, put a dash then the name: Be the change — Gandhi. Quotes you already have are skipped.</small>
            <textarea rows="8" placeholder="Paste your list here" value={bulk} onChange={(e) => setBulk(e.target.value)} />
            <button className="primary">Add all</button>
          </form>
        )}
      </Sheet>
    </section>
  )
}
