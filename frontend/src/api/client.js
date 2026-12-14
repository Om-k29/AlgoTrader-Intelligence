const API = 'http://localhost:8000'

// overrides: { sl_points, tp_points, max_trades_day, cooldown_min, min_risk_reward }
// Only keys with real numeric values are sent, so untouched fields fall back to backend defaults.
export async function proposeStrategy(text, overrides = {}) {
  const body = { text }
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === 'number' && Number.isFinite(value)) body[key] = value
  }
  const r = await fetch(`${API}/propose`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return r.json()
}

export async function deployProposal(proposalId, algoName) {
  const r = await fetch(`${API}/deploy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ proposal_id: proposalId, algo_name: algoName }),
  })
  return r.json()
}

export async function listAlgos() {
  const r = await fetch(`${API}/algos`)
  return r.json()
}

export async function toggleAlgo(algo) {
  const r = await fetch(`${API}/algos/${encodeURIComponent(algo)}/toggle`, { method: 'PATCH' })
  return r.json()
}

export async function deleteAlgo(algo) {
  const r = await fetch(`${API}/algos/${encodeURIComponent(algo)}`, { method: 'DELETE' })
  return r.json()
}

export async function getDashboard(algo) {
  const r = await fetch(`${API}/dashboard/${encodeURIComponent(algo)}`)
  if (!r.ok) {
    const err = await r.json().catch(() => ({}))
    throw new Error(err.detail || `Request failed (${r.status})`)
  }
  return r.json()
}

export async function uploadKnowledgeDoc(file) {
  const formData = new FormData()
  formData.append('file', file)
  const r = await fetch(`${API}/knowledge/upload`, { method: 'POST', body: formData })
  if (!r.ok) {
    const err = await r.json().catch(() => ({}))
    throw new Error(err.detail || `Upload failed (${r.status})`)
  }
  return r.json()
}

export async function listKnowledgeDocuments() {
  const r = await fetch(`${API}/knowledge/documents`)
  return r.json()
}

export async function deleteKnowledgeDocument(source) {
  const r = await fetch(`${API}/knowledge/documents/${encodeURIComponent(source)}`, { method: 'DELETE' })
  if (!r.ok) {
    const err = await r.json().catch(() => ({}))
    throw new Error(err.detail || `Delete failed (${r.status})`)
  }
  return r.json()
}

// The user flagged candles whose signal is wrong: the Dynamic Strategy Agent runs again with those corrections.
export async function refineProposal(proposalId, flags) {
  const r = await fetch(`${API}/refine`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ proposal_id: proposalId, flags }),
  })
  return r.json()
}
