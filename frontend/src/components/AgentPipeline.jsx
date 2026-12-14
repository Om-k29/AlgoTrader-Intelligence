import { Fragment, useEffect, useRef, useState } from 'react'
import AgentDetail, { agentSeconds, formatDuration } from './AgentDetails.jsx'

// Monochrome on purpose: neutral greys, green for "working / done", red only for a stop.
export const AGENTS = {
  interpreter: { short: 'Interpreter', label: 'Interpreter agent', detail: 'Reading your idea, searching the knowledge base' },
  dynamic: { short: 'Strategy gen', label: 'Dynamic strategy agent', detail: 'Generating code and sandbox-testing it' },
  validator: { short: 'Validator', label: 'Validator / risk agent', detail: 'Checking lot size and risk-reward limits' },
  context: { short: 'Market context', label: 'Market context agent', detail: 'Scoring news sentiment and ML price bias' },
}

export function Glyph({ name }) {
  const paths = {
    interpreter: <><path d="M4 5h16v10H9l-5 4V5z" /><path d="M8 9h8M8 12h5" /></>,
    dynamic: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 5l-4 14" />,
    validator: <><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
    context: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

export function getOutcome(proposal) {
  const isDynamic = !!proposal && (
    proposal.summary?.includes('custom generated logic')
    || proposal.stage_reached === 'codegen' || proposal.stage_reached === 'backtest'
  )
  const isClarification = proposal?.stage_reached === 'clarification'

  // Real execution order: the dynamic agent runs BEFORE the validator on that path.
  const keys = isDynamic ? ['interpreter', 'dynamic', 'validator'] : ['interpreter', 'validator']
  if (!proposal || proposal.market_context) keys.push('context')

  let failedIndex = -1
  if (proposal && !proposal.approved && !isClarification) {
    const stage = proposal.stage_reached
    if (stage === 'validator') failedIndex = keys.indexOf('validator')
    else if (stage === 'codegen' || stage === 'backtest') failedIndex = keys.indexOf('dynamic')
    else failedIndex = 0
    if (failedIndex < 0) failedIndex = 0
  }
  return { keys, failedIndex, clarificationIndex: isClarification ? 0 : -1 }
}

export function resultText(key, proposal) {
  if (key === 'interpreter') {
    const viaCodegen = proposal?.summary?.includes('custom generated logic')
      || proposal?.stage_reached === 'codegen' || proposal?.stage_reached === 'backtest'
    return viaCodegen
      ? 'No built-in match, routed to code generation'
      : 'Parsed and matched to a strategy'
  }
  if (key === 'validator') return 'Risk checks passed'
  if (key === 'dynamic') {
    const src = proposal?.grounding_sources
    return 'Code generated, ran clean in sandbox' + (src?.length ? ` · grounded in ${src.join(', ')}` : '')
  }
  const ctx = proposal?.market_context
  if (!ctx) return 'Unavailable this time'
  return `${ctx.sentiment?.label} sentiment · ML bias ${ctx.ml_bias?.direction}`
}

export default function AgentPipeline({ proposal, pending = false, onDone }) {
  const [{ keys, failedIndex, clarificationIndex }] = useState(() => getOutcome(proposal))
  const stopIndex = failedIndex !== -1 ? failedIndex : clarificationIndex
  const reachableCount = stopIndex === -1 ? keys.length : stopIndex + 1
  const [doneCount, setDoneCount] = useState(0)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    if (pending) return
    const timers = keys.slice(0, reachableCount).map((_, i) => setTimeout(() => setDoneCount(i + 1), 450 * (i + 1)))
    timers.push(setTimeout(() => doneRef.current?.(), 450 * reachableCount + 250))
    return () => timers.forEach(clearTimeout)
  }, [pending])

  const status = (i) => {
    if (i < doneCount) return i === failedIndex ? 'failed' : i === clarificationIndex ? 'asking' : 'done'
    if (i === doneCount && i < reachableCount) return 'running'
    return 'idle'
  }

  const finished = !pending && doneCount >= reachableCount
  const chip = !finished ? { text: 'Working', tone: 'run' }
    : failedIndex !== -1 ? { text: 'Stopped', tone: 'bad' }
    : clarificationIndex !== -1 ? { text: 'Needs input', tone: 'ask' }
    : { text: 'Complete', tone: 'ok' }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <span style={s.title}>Agents{proposal?.timings && Object.keys(proposal.timings).length ? <span style={s.rowTime}>total {formatDuration(Object.values(proposal.timings).reduce((sum, v) => sum + v, 0))}</span> : null}</span>
        <span style={s.chip(chip.tone)}>
          {chip.tone === 'run' && <span style={s.miniSpin} />}
          {chip.text}
        </span>
      </div>

      <div style={s.chain}>
        {keys.map((key, i) => {
          const st = status(i)
          const prev = i > 0 ? status(i - 1) : null
          const flowing = st === 'running' && prev === 'done'
          return (
            <Fragment key={key}>
              {i > 0 && (
                <div style={s.connectorBox}>
                  <div className={flowing ? 'flow-line' : undefined} style={s.connector(prev === 'done', flowing)} />
                </div>
              )}
              <div style={s.nodeWrap}>
                <div className={st === 'running' ? 'agent-pulse' : undefined} style={s.node(st)}>
                  <Glyph name={key} />
                  {st === 'running' && <span style={s.spinRing} />}
                  {(st === 'done' || st === 'failed' || st === 'asking') && (
                    <span style={s.badge(st)}>{st === 'done' ? '✓' : st === 'failed' ? '✕' : '?'}</span>
                  )}
                </div>
                <div style={s.nodeLabel(st)}>{AGENTS[key].short}</div>
              </div>
            </Fragment>
          )
        })}
      </div>

      <div style={s.rows}>
        {keys.map((key, i) => {
          const st = status(i)
          if (st === 'idle') return null
          let text = AGENTS[key].detail
          let color = 'var(--text-dim)'
          if (st === 'done') { text = resultText(key, proposal); color = 'var(--text)' }
          if (st === 'failed') { text = 'Stopped here, see the message below'; color = 'var(--red)' }
          if (st === 'asking') { text = 'Needs one detail before continuing'; color = 'var(--text)' }
          return (
            <div key={key} className="fade-up" style={s.row}>
              <span style={s.rowIcon(st)}>
                {st === 'running' ? <span style={s.miniSpin} /> : st === 'done' ? '✓' : st === 'failed' ? '✕' : '?'}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={s.rowTitle}>
                  {AGENTS[key].label}
                  {proposal && agentSeconds(key, proposal.timings) !== null ? <span style={s.rowTime}>{formatDuration(agentSeconds(key, proposal.timings))}</span> : null}
                </div>
                <div style={{ ...s.rowText, color }}>{text}{st === 'running' ? ' …' : ''}</div>
                {(st === 'done' || st === 'failed') && proposal ? <AgentDetail agent={key} proposal={proposal} /> : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const NODE = 46
const s = {
  wrap: { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '11px 16px', borderBottom: '1px solid var(--border)',
  },
  title: { fontSize: 13, fontWeight: 600 },
  chip: (tone) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '3px 10px', borderRadius: 999,
    color: tone === 'ok' ? 'var(--accent)' : tone === 'bad' ? 'var(--red)' : tone === 'ask' ? 'var(--text)' : 'var(--text-dim)',
    background: tone === 'ok' ? 'var(--accent-soft)' : 'transparent',
    border: `1px solid ${tone === 'ok' ? 'var(--accent-dim)' : tone === 'bad' ? 'rgba(255,69,58,0.35)' : 'var(--border)'}`,
  }),
  miniSpin: {
    width: 10, height: 10, borderRadius: '50%', display: 'inline-block',
    border: '1.5px solid var(--border)', borderTopColor: 'var(--accent)', animation: 'spin 0.7s linear infinite',
  },
  chain: { display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '22px 16px 16px' },
  nodeWrap: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 84 },
  node: (st) => ({
    position: 'relative', width: NODE, height: NODE, borderRadius: '50%', background: 'var(--panel-raised)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: st === 'failed' ? 'var(--red)' : st === 'running' || st === 'done' ? 'var(--accent)' : st === 'asking' ? 'var(--text)' : 'var(--text-dim)',
    border: `1px solid ${st === 'failed' ? 'var(--red)' : st === 'running' ? 'var(--accent)' : st === 'done' ? 'var(--accent-dim)' : st === 'asking' ? 'var(--text-dim)' : 'var(--border)'}`,
    opacity: st === 'idle' ? 0.5 : 1,
    transition: 'opacity 0.3s, border-color 0.3s',
  }),
  spinRing: {
    position: 'absolute', inset: -5, borderRadius: '50%', border: '2px solid transparent',
    borderTopColor: 'var(--accent)', animation: 'spin 0.9s linear infinite',
  },
  badge: (st) => ({
    position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: '50%',
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#0a0a0a',
    background: st === 'done' ? 'var(--accent)' : st === 'failed' ? 'var(--red)' : 'var(--text)',
    border: '2px solid var(--panel)',
  }),
  nodeLabel: (st) => ({ fontSize: 11, color: st === 'idle' ? 'var(--text-dim)' : 'var(--text)', textAlign: 'center' }),
  connectorBox: { width: 44, height: NODE, display: 'flex', alignItems: 'center', color: 'var(--accent)' },
  connector: (solid, flowing) => ({
    width: '100%', height: 2, borderRadius: 1,
    background: flowing ? undefined : solid ? 'var(--accent-dim)' : 'var(--border)',
  }),
  rows: { borderTop: '1px solid var(--border)' },
  row: { display: 'flex', gap: 12, alignItems: 'flex-start', padding: '11px 16px', borderBottom: '1px solid var(--border-soft)' },
  rowIcon: (st) => ({
    width: 18, height: 18, flexShrink: 0, marginTop: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 11, fontWeight: 600,
    color: st === 'done' ? 'var(--accent)' : st === 'failed' ? 'var(--red)' : 'var(--text)',
  }),
  rowTitle: { fontSize: 13, fontWeight: 500 },
  rowTime: { marginLeft: 10, fontSize: 11, fontWeight: 400, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' },
  rowText: { fontSize: 12, lineHeight: 1.55, marginTop: 2 },
}
