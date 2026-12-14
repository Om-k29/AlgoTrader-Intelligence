import { useState, useRef, useEffect, useCallback } from 'react'
import { uploadKnowledgeDoc, listKnowledgeDocuments, deleteKnowledgeDocument } from '../api/client.js'

export default function KnowledgeView() {
  const [dragOver, setDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState(null)
  const [docs, setDocs] = useState([])
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [busy, setBusy] = useState(null)
  const inputRef = useRef(null)

  const refresh = useCallback(() => {
    listKnowledgeDocuments().then(setDocs).catch(() => {})
  }, [])
  useEffect(() => { refresh() }, [refresh])

  async function handleFile(file) {
    if (!file) return
    const ext = file.name.split('.').pop().toLowerCase()
    if (!['pdf', 'txt'].includes(ext)) {
      setError('Only .pdf and .txt files are supported.')
      return
    }
    setUploading(true)
    setError(null)
    try {
      await uploadKnowledgeDoc(file)
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
    }
  }

  async function handleDelete(source) {
    setBusy(source)
    try {
      await deleteKnowledgeDocument(source)
      setConfirmDelete(null)
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section style={s.wrap}>
      <h1 style={s.h1}>Knowledge base</h1>
      <p style={s.sub}>
        Add a PDF or text document describing a new trading concept. The Dynamic Strategy
        Agent can only generate code for a concept if it's grounded here — without a real
        document behind it, it refuses rather than guesses.
      </p>

      <div
        style={s.dropzone(dragOver)}
        onDragOver={e => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]) }}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.txt"
          style={{ display: 'none' }}
          onChange={e => handleFile(e.target.files[0])}
        />
        <div style={s.dropzoneText}>
          {uploading ? 'UPLOADING…' : 'Drop a .pdf or .txt file here, or click to browse'}
        </div>
      </div>

      {error && <p style={s.error}>{error}</p>}

      <div style={s.headRow}>
        <h2 style={s.h2}>Documents in the knowledge base</h2>
        <button style={s.refreshBtn} onClick={refresh}>↻ refresh</button>
      </div>

      {docs.length === 0 ? (
        <p style={s.empty}>Nothing uploaded yet — only the original ICT/SMC notes are in the base.</p>
      ) : (
        <div style={s.list}>
          {docs.map(d => (
            <div key={d.source} style={s.row}>
              <div>
                <div style={s.rowName}>{d.source}</div>
                <div style={s.rowMeta}>{d.chunks} chunk{d.chunks === 1 ? '' : 's'}</div>
              </div>
              {confirmDelete === d.source ? (
                <div style={s.confirmRow}>
                  <button style={s.confirmBtn} onClick={() => handleDelete(d.source)} disabled={busy === d.source}>CONFIRM DELETE</button>
                  <button style={s.cancelBtn} onClick={() => setConfirmDelete(null)}>CANCEL</button>
                </div>
              ) : (
                <button style={s.deleteBtn} onClick={() => setConfirmDelete(d.source)}>DELETE</button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

const s = {
  wrap: { maxWidth: 900, margin: '0 auto', padding: '48px 32px' },
  h1: { fontSize: 28, margin: '0 0 10px', fontWeight: 700, letterSpacing: '-0.01em' },
  h2: { fontSize: 14, margin: 0, fontFamily: 'var(--font-mono)', color: 'var(--text-dim)', letterSpacing: '0.03em' },
  sub: { color: 'var(--text-dim)', fontSize: 14, lineHeight: 1.6, maxWidth: 560, margin: '0 0 28px' },
  dropzone: (active) => ({
    border: `1px dashed ${active ? 'var(--amber)' : 'var(--border)'}`,
    borderRadius: 10, padding: '48px 24px', textAlign: 'center', cursor: 'pointer',
    background: active ? 'var(--panel-raised)' : 'var(--panel)', transition: 'border-color 0.15s',
  }),
  dropzoneText: { fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--text-dim)' },
  error: { color: 'var(--red)', fontSize: 13, fontFamily: 'var(--font-mono)', marginTop: 16 },
  headRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 36, marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--border)' },
  refreshBtn: { background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-dim)', cursor: 'pointer', fontSize: 11, fontFamily: 'var(--font-mono)', padding: '6px 10px' },
  empty: { color: 'var(--text-dim)', fontSize: 13, fontFamily: 'var(--font-mono)' },
  list: { display: 'flex', flexDirection: 'column', gap: 8 },
  row: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, padding: '12px 14px',
  },
  rowName: { fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text)', marginBottom: 2 },
  rowMeta: { fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-dim)' },
  confirmRow: { display: 'flex', gap: 8 },
  confirmBtn: {
    background: 'var(--red)', border: 'none', borderRadius: 4, color: '#0a0a0a',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px', fontWeight: 600,
  },
  cancelBtn: {
    background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-dim)',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px',
  },
  deleteBtn: {
    background: 'none', border: '1px solid var(--red)', borderRadius: 4, color: 'var(--red)',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px', letterSpacing: '0.03em',
  },
}