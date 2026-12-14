import { useRef, useState } from 'react'
import AgentPipeline from '../components/AgentPipeline.jsx'
import ProposalCard from '../components/ProposalCard.jsx'
import AgentStepper from '../components/AgentStepper.jsx'
import DeploySuccess from '../components/DeploySuccess.jsx'
import { proposeStrategy, deployProposal, refineProposal } from '../api/client.js'
import { AgentActions } from '../components/AgentActions.js'
import { parseSummary } from '../utils/summary.js'

// `def` mirrors the backend defaults (SignalConfig + validator). If you change them in Python, change them here.
const ADV_FIELDS = [
  { key: 'sl_points', label: 'Stop loss (points)', def: 300, int: true, min: 1 },
  { key: 'tp_points', label: 'Take profit (points)', def: 600, int: true, min: 1 },
  { key: 'max_trades_day', label: 'Max trades per day', def: 3, int: true, min: 1 },
  { key: 'cooldown_min', label: 'Cooldown (minutes)', def: 1, int: true, min: 0 },
  { key: 'min_risk_reward', label: 'Min risk : reward', def: 2.0, int: false, min: 0.1 },
  // Realized loss in account currency that stops NEW entries for the rest of the day. Off unless set.
  { key: 'max_daily_loss', label: 'Max daily loss ($)', def: null, int: false, min: 0.01, step: 1 },
]
const fmtDef = (f) => (f.def === null ? 'off' : f.int ? String(f.def) : f.def.toFixed(1))
const EMPTY_ADV = Object.fromEntries(ADV_FIELDS.map(f => [f.key, '']))
const STAGE_NAMES = { interpreter: 'interpreter', validator: 'validator', codegen: 'code generation', backtest: 'sandbox backtest' }

// Turns the raw input strings into { overrides, error }. Blank fields are simply left out.
function buildOverrides(adv) {
  const overrides = {}
  for (const f of ADV_FIELDS) {
    const raw = String(adv[f.key]).trim()
    if (raw === '') continue
    const n = Number(raw)
    if (!Number.isFinite(n)) return { overrides: {}, error: `${f.label}: enter a number` }
    if (f.int && !Number.isInteger(n)) return { overrides: {}, error: `${f.label}: whole numbers only` }
    if (n < f.min) return { overrides: {}, error: `${f.label}: must be at least ${f.min}` }
    overrides[f.key] = n
  }
  return { overrides, error: null }
}

export default function StrategyView({ onDeployed, onGoToAlgos, onGoToKnowledge }) {
  const [text, setText] = useState('')
  const [proposing, setProposing] = useState(false)
  const [proposal, setProposal] = useState(null)
  const [algoName, setAlgoName] = useState('')
  const [deploying, setDeploying] = useState(false)
  const [deployError, setDeployError] = useState(null)
  const [clarificationAnswer, setClarificationAnswer] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [adv, setAdv] = useState(EMPTY_ADV)
  const [advError, setAdvError] = useState(null)
  const [askSettings, setAskSettings] = useState(false)
  const [deployed, setDeployed] = useState(null)
  const [refining, setRefining] = useState(false)
  const [refineError, setRefineError] = useState(null)
  const [startAt, setStartAt] = useState(null)
  const firstAdvRef = useRef(null)

  async function runPropose(fullText) {
    const { overrides, error } = buildOverrides(adv)
    if (error) {
      setAdvError(error)
      setShowAdvanced(true)
      return
    }
    setAdvError(null)
    setAskSettings(false)
    setDeployed(null)
    setStartAt(null)
    setRefineError(null)
    setProposing(true)
    setProposal(null)
    setDeployError(null)
    try {
      const data = await proposeStrategy(fullText, overrides)
      setProposal(data)
    } catch (err) {
      setProposal({ approved: false, message: `Could not reach the API. Is it running? (${err.message})` })
    } finally {
      setProposing(false)
    }
  }

  // First press: if no trade settings were chosen, ask instead of silently using defaults.
  function handleSubmit(e) {
    e.preventDefault()
    if (!text.trim() || proposing) return
    const { overrides, error } = buildOverrides(adv)
    if (error) {
      setAdvError(error)
      setShowAdvanced(true)
      return
    }
    if (Object.keys(overrides).length === 0) {
      setAskSettings(true)
      return
    }
    runPropose(text)
  }

  // The user flagged candles with a wrong signal: the Dynamic Strategy Agent rewrites the strategy with that feedback.
  async function handleRefine(flags) {
    if (!proposal || refining) return
    setRefining(true)
    setRefineError(null)
    try {
      const data = await refineProposal(proposal.proposal_id, flags)
      if (data.proposal_id) {
        setProposal(data)
        setStartAt('dynamic')
      } else {
        setRefineError(typeof data.detail === 'string' ? data.detail : 'Could not apply the correction.')
      }
    } catch (err) {
      setRefineError(`Could not reach the API. Is it running? (${err.message})`)
    } finally {
      setRefining(false)
    }
  }

  function customize() {
    setAskSettings(false)
    setShowAdvanced(true)
    setTimeout(() => firstAdvRef.current?.focus(), 0)
  }

  function handleClarificationSubmit(e) {
    e.preventDefault()
    if (!clarificationAnswer.trim() || proposing) return
    const combined = `${text} ${clarificationAnswer}`.trim()
    setText(combined)
    setClarificationAnswer('')
    runPropose(combined)
  }

  async function handleDeploy() {
    if (!algoName.trim() || !proposal || deploying) return
    setDeploying(true)
    setDeployError(null)
    try {
      const data = await deployProposal(proposal.proposal_id, algoName)
      if (data.success) {
        setDeployed({ name: algoName.trim(), message: data.message, rows: parseSummary(proposal.summary).rows })
        setProposal(null)
        setText('')
        setAlgoName('')
        setClarificationAnswer('')
        setAdv(EMPTY_ADV)
        setShowAdvanced(false)
        setAdvError(null)
        setAskSettings(false)
        onDeployed?.()
      } else {
        setDeployError(data.message)
      }
    } catch (err) {
      setDeployError(`Could not reach the API. Is it running? (${err.message})`)
    } finally {
      setDeploying(false)
    }
  }

  const isClarification = proposal && !proposal.approved && proposal.stage_reached === 'clarification'
  const activeCount = ADV_FIELDS.filter(f => String(adv[f.key]).trim() !== '').length
  const slN = Number(adv.sl_points)
  const tpN = Number(adv.tp_points)
  const impliedRR = slN > 0 && tpN > 0 ? (tpN / slN).toFixed(2) : null

  // Shown on the step where the agents stopped (a question for you, or the reason it stopped).
  const stopCard = !proposal || proposal.approved ? null : isClarification ? (
    <div className="fade-up" style={s.askCard}>
      <p style={s.askQuestion}>{proposal.message}</p>
      <form onSubmit={handleClarificationSubmit} style={s.askForm}>
        <span style={s.prompt}>&gt;</span>
        <input
          style={s.askInput}
          value={clarificationAnswer}
          onChange={e => setClarificationAnswer(e.target.value)}
          placeholder={proposal.missing_field === 'symbol' ? 'e.g. euro' : 'e.g. M15'}
          disabled={proposing}
          autoFocus
        />
        <button style={s.goBtn} type="submit" disabled={proposing || !clarificationAnswer.trim()}>
          Answer
        </button>
      </form>
    </div>
  ) : (
    <div className="fade-up" style={s.errorCard}>
      <div style={s.errorKicker}>Stopped at {STAGE_NAMES[proposal.stage_reached] || 'pipeline'}</div>
      <p style={s.errorText}>{proposal.message}</p>
      {proposal.stage_reached === 'codegen' && /grounding/i.test(proposal.message || '') && (
        <div style={s.hintBox}>
          <p style={s.hintText}>
            This idea isn't one of the built-in strategies and the knowledge base has nothing on it yet.
            Upload a PDF or text file that explains the concept, or describe it in more detail.
          </p>
          {onGoToKnowledge && (
            <button type="button" style={s.ghostBtn} onClick={onGoToKnowledge}>Open knowledge base</button>
          )}
        </div>
      )}
    </div>
  )

  // The last step: the proposal and the deploy form.
  const finalStep = proposal?.approved ? (
    <>
      <ProposalCard summary={proposal.summary} />
      <form className="fade-up" style={s.deployBar} onSubmit={e => { e.preventDefault(); handleDeploy() }}>
        <div style={s.deployText}>
          <div style={s.deployTitle}>Confirm and deploy</div>
          <div style={s.deployNote}>Nothing runs until you confirm.</div>
        </div>
        <input
          style={s.nameInput}
          value={algoName}
          onChange={e => setAlgoName(e.target.value)}
          placeholder="algo name, e.g. fvg_eur"
          disabled={deploying}
        />
        <button style={s.goBtn} type="submit" disabled={deploying || !algoName.trim()}>
          {deploying ? 'Deploying…' : 'Deploy'}
        </button>
      </form>
      {deployError && <p style={s.error}>{deployError}</p>}
    </>
  ) : null

  return (
    <div style={s.split}>
      <div style={s.leftPanel}>
        <div style={s.leftInner}>
          <h1 style={s.h1}>Describe a strategy</h1>
          <p style={s.sub}>Plain English. The agents on the right take it from there.</p>

          <form onSubmit={handleSubmit} noValidate>
            <textarea
              style={s.bigInput}
              value={text}
              onChange={e => { setText(e.target.value); setAskSettings(false) }}
              placeholder="buy or sell euro based on fair value gaps"
              disabled={proposing}
              rows={5}
            />

            <div style={s.controlRow}>
              <button
                type="button"
                style={s.advToggle}
                onClick={() => setShowAdvanced(v => !v)}
                aria-expanded={showAdvanced}
              >
                <span style={{ display: 'inline-block', width: 10 }}>{showAdvanced ? '▾' : '▸'}</span>
                Advanced settings
                {activeCount > 0 && <span style={s.countPill}>{activeCount}</span>}
              </button>
              <button style={s.goBtn} type="submit" disabled={proposing || !text.trim()}>
                {proposing ? 'Working…' : 'Interpret'}
              </button>
            </div>

            {showAdvanced && (
              <div style={s.advPanel}>
                <p style={s.advHint}>Optional. Blank fields use the default shown. The validator still checks every value.</p>
                <div style={s.advGrid}>
                  {ADV_FIELDS.map((f, idx) => (
                    <label key={f.key} style={s.advLabel}>
                      <span style={s.advLabelText}>{f.label}</span>
                      <input
                        ref={idx === 0 ? firstAdvRef : undefined}
                        style={s.advInput}
                        type="number"
                        inputMode={f.int ? 'numeric' : 'decimal'}
                        step={f.step ?? (f.int ? 1 : 0.1)}
                        min={f.min}
                        value={adv[f.key]}
                        onChange={e => { setAdv(a => ({ ...a, [f.key]: e.target.value })); setAdvError(null); setAskSettings(false) }}
                        placeholder={`default ${fmtDef(f)}`}
                        disabled={proposing}
                      />
                    </label>
                  ))}
                </div>
                {impliedRR && <p style={s.advHint}>SL and TP imply a risk:reward of {impliedRR}</p>}
                {activeCount > 0 && (
                  <button type="button" style={s.advReset} onClick={() => { setAdv(EMPTY_ADV); setAdvError(null) }}>
                    Reset to defaults
                  </button>
                )}
              </div>
            )}

            {advError && <p style={s.error}>{advError}</p>}
          </form>

          {askSettings && (
            <div className="fade-up" style={s.settingsPrompt} role="group" aria-label="Trade settings">
              <div style={s.settingsTitle}>Trade settings aren't set</div>
              <p style={s.settingsText}>This strategy will run with these defaults unless you change them:</p>
              <div style={s.defaultChips}>
                {ADV_FIELDS.map(f => (
                  <span key={f.key} style={s.defaultChip}>{f.label.replace(/ \(.*\)/, '')} <b style={s.defaultVal}>{fmtDef(f)}</b></span>
                ))}
              </div>
              <div style={s.settingsActions}>
                <button type="button" style={s.goBtn} onClick={() => runPropose(text)}>Use defaults</button>
                <button type="button" style={s.ghostBtn} onClick={customize}>Customize</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div style={s.rightPanel}>
        {deployed ? (
          <DeploySuccess
            name={deployed.name}
            message={deployed.message}
            rows={deployed.rows}
            onAlgos={onGoToAlgos}
            onAnother={() => setDeployed(null)}
          />
        ) : proposing && !proposal ? (
          <div style={s.resultPanel}><AgentPipeline key="pending" pending /></div>
        ) : !proposal ? (
          <div style={s.emptyState}>
            <p style={s.emptyText}>Agent activity and results will appear here once you submit a strategy.</p>
          </div>
        ) : (
          <div style={s.resultPanel}>
            <AgentActions.Provider value={{ onRefine: handleRefine, refining, refineError }}>
              <AgentStepper key={proposal.proposal_id || 'result'} proposal={proposal} stopCard={stopCard} finalStep={finalStep} startAt={startAt} />
            </AgentActions.Provider>
          </div>
        )}
      </div>
    </div>
  )
}

const s = {
  split: { display: 'flex', minHeight: 'calc(100vh - 49px)' },
  // Sticky: stays under the header while the agents on the right scroll. Long content scrolls inside it.
  leftPanel: { width: '38%', minWidth: 340, padding: '40px 32px', position: 'sticky', top: 49, alignSelf: 'flex-start',
    maxHeight: 'calc(100vh - 49px)', overflowY: 'auto' },
  leftInner: { width: '100%', maxWidth: 440, margin: '0 auto' },
  h1: { fontSize: 22, lineHeight: 1.2, margin: '0 0 6px', fontWeight: 600, letterSpacing: '-0.015em' },
  sub: { color: 'var(--text-dim)', fontSize: 13, lineHeight: 1.6, margin: '0 0 22px' },
  bigInput: {
    width: '100%', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10,
    padding: 14, color: 'var(--text)', fontFamily: 'var(--font-display)', fontSize: 14, lineHeight: 1.6,
    resize: 'none', outline: 'none', marginBottom: 12,
  },
  controlRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 },
  goBtn: {
    background: 'var(--accent)', color: '#0a0a0a', border: 'none', borderRadius: 8,
    padding: '8px 18px', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
  },
  ghostBtn: {
    background: 'none', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8,
    padding: '8px 16px', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap',
  },
  advToggle: {
    background: 'none', border: 'none', color: 'var(--text-dim)', fontSize: 12.5, cursor: 'pointer',
    padding: '4px 0', display: 'inline-flex', alignItems: 'center', gap: 6,
  },
  countPill: {
    fontSize: 10, color: 'var(--accent)', background: 'var(--accent-soft)', border: '1px solid var(--accent-dim)',
    borderRadius: 999, padding: '0 6px', lineHeight: '16px',
  },
  advPanel: { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 14, marginBottom: 12 },
  advHint: { color: 'var(--text-dim)', fontSize: 12, lineHeight: 1.55, margin: '0 0 10px' },
  advGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 6 },
  advLabel: { display: 'flex', flexDirection: 'column', gap: 4 },
  advLabelText: { color: 'var(--text-dim)', fontSize: 11.5 },
  advInput: {
    background: 'var(--panel-raised)', border: '1px solid var(--border)', borderRadius: 6,
    padding: '7px 9px', color: 'var(--text)', fontFamily: 'var(--font-mono)', fontSize: 12.5, outline: 'none', width: '100%',
  },
  advReset: {
    background: 'none', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-dim)',
    fontSize: 11.5, padding: '5px 10px', cursor: 'pointer', marginTop: 6,
  },
  settingsPrompt: { marginTop: 4, padding: 14, borderRadius: 10, background: 'var(--panel)', border: '1px solid var(--border)' },
  settingsTitle: { fontSize: 13, fontWeight: 600 },
  settingsText: { fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.6, margin: '4px 0 10px' },
  defaultChips: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 },
  defaultChip: { fontSize: 11, color: 'var(--text-dim)', padding: '3px 9px', border: '1px solid var(--border)', borderRadius: 999 },
  defaultVal: { color: 'var(--text)', fontFamily: 'var(--font-mono)', fontWeight: 500 },
  settingsActions: { display: 'flex', gap: 8 },

  rightPanel: { flex: 1, padding: '32px 36px', minWidth: 0, borderLeft: '1px solid var(--border)' },
  emptyState: { height: '100%', minHeight: 320, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: 'var(--text-dim)', fontSize: 13, maxWidth: 300, textAlign: 'center', lineHeight: 1.7 },
  resultPanel: { maxWidth: 680, margin: '0 auto' },

  prompt: { color: 'var(--accent)', fontFamily: 'var(--font-mono)', fontSize: 14 },
  error: { color: 'var(--red)', fontSize: 12.5, marginTop: 12, lineHeight: 1.6 },

  askCard: { marginTop: 16, padding: 16, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10 },
  askQuestion: { fontSize: 13, color: 'var(--text)', margin: '0 0 12px', lineHeight: 1.6 },
  askForm: { display: 'flex', alignItems: 'center', gap: 10 },
  askInput: {
    flex: 1, background: 'var(--panel-raised)', border: '1px solid var(--border)', borderRadius: 6,
    padding: '8px 10px', color: 'var(--text)', fontFamily: 'var(--font-mono)', fontSize: 13, outline: 'none',
  },

  deployBar: {
    marginTop: 24, padding: '12px 14px', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    background: 'var(--accent-soft)', border: '1px solid var(--accent-dim)',
  },
  deployText: { flex: '1 1 140px' },
  deployTitle: { fontSize: 13, fontWeight: 600 },
  deployNote: { fontSize: 12, color: 'var(--text-dim)', marginTop: 1 },
  nameInput: {
    flex: '1 1 180px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 6,
    padding: '8px 10px', color: 'var(--text)', fontFamily: 'var(--font-mono)', fontSize: 12.5, outline: 'none',
  },

  errorCard: {
    marginTop: 16, padding: 16, borderRadius: 10, background: 'var(--panel)',
    border: '1px solid var(--border)', borderLeft: '3px solid var(--red)',
  },
  errorKicker: { fontSize: 12, fontWeight: 600, color: 'var(--red)' },
  errorText: { fontSize: 13, lineHeight: 1.65, margin: '6px 0 0', wordBreak: 'break-word' },
  hintBox: { marginTop: 14, paddingTop: 14, borderTop: '1px dashed var(--border)' },
  hintText: { fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.7, margin: '0 0 10px' },
}
