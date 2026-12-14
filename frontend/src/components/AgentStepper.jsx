import { useMemo, useState } from 'react'
import AgentDetail, { agentSeconds, formatDuration } from './AgentDetails.jsx'
import MarketContextCard from './MarketContextCard.jsx'
import { AGENTS, Glyph, getOutcome, resultText } from './AgentPipeline.jsx'
import { parseSummary } from '../utils/summary.js'

// One agent per screen. Each step shows that agent's FULL details; "Next" opens the following agent,
// and the last step is the proposal and the deploy form. Nothing is hidden, it is just shown in order.

const FINAL = 'final'

function FinalGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4M7 9l5-5 5 5" /><path d="M5 20h14" />
    </svg>
  )
}

export default function AgentStepper({ proposal, finalStep, stopCard, startAt = null }) {
  const { keys: outcomeKeys, failedIndex, clarificationIndex } = useMemo(() => getOutcome(proposal), [proposal])
  const approved = !!proposal.approved
  // An approved proposal always gets a market-context step, even when news was unavailable, so that note is not lost.
  const keys = approved && !outcomeKeys.includes('context') ? [...outcomeKeys, 'context'] : outcomeKeys
  const stopIndex = failedIndex !== -1 ? failedIndex : clarificationIndex
  const reachable = stopIndex === -1 ? keys.length : stopIndex + 1
  const steps = [...keys.slice(0, reachable), ...(approved ? [FINAL] : [])]
  const nodes = [...keys, FINAL]

  const startIdx = Math.max(0, startAt ? steps.indexOf(startAt) : 0)  // after a correction, open on the Dynamic agent
  const [current, setCurrent] = useState(startIdx)
  const [unlocked, setUnlocked] = useState(startIdx)
  const here = steps[current]
  const isStop = here !== FINAL && current === stopIndex
  const status = (i) => (i === failedIndex ? 'failed' : i === clarificationIndex ? 'asking' : 'done')

  const total = proposal.timings && Object.keys(proposal.timings).length
    ? Object.values(proposal.timings).reduce((sum, v) => sum + v, 0) : null
  const chip = failedIndex !== -1 ? { text: 'Stopped', tone: 'bad' }
    : clarificationIndex !== -1 ? { text: 'Needs input', tone: 'ask' } : { text: 'Complete', tone: 'ok' }

  function go(i) {
    setCurrent(i)
    setUnlocked(u => Math.max(u, i))
  }
  const nextKey = steps[current + 1]
  const nextLabel = nextKey === FINAL ? 'Review proposal and deploy' : nextKey ? AGENTS[nextKey].label : ''

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <span style={s.title}>
          Agents{total !== null ? <span style={s.dim}>total {formatDuration(total)}</span> : null}
        </span>
        <span style={s.chip(chip.tone)}>{chip.text}</span>
      </div>

      <div style={s.chain} role="tablist" aria-label="Agent steps">
        {nodes.map((key, i) => {
          const real = i < steps.length
          const reached = real && i <= unlocked
          const isCurrent = real && i === current
          const st = !real ? 'idle' : key === FINAL ? 'ready' : status(i)
          const label = key === FINAL ? 'Deploy' : AGENTS[key].short
          return (
            <div key={key} style={s.stepWrap}>
              {i > 0 && <div style={s.link(reached)} />}
              <button type="button" role="tab" aria-selected={isCurrent} disabled={!reached}
                aria-label={`Step ${i + 1}: ${label}${isCurrent ? ' (open)' : ''}`}
                onClick={() => go(i)} style={s.node(st, isCurrent, reached)}>
                {key === FINAL ? <FinalGlyph /> : <Glyph name={key} />}
                {reached && st !== 'ready' && <span style={s.badge(st)}>{st === 'done' ? '✓' : st === 'failed' ? '✕' : '?'}</span>}
              </button>
              <div style={s.nodeLabel(isCurrent, reached)}>{label}</div>
            </div>
          )
        })}
      </div>

      <section key={here} className="fade-up" style={s.body} aria-live="polite">
        <div style={s.progress}>Step {current + 1} of {steps.length}</div>

        {here === FINAL ? (
          <>
            <div style={s.bodyHead}>
              <span style={s.bodyIcon('ready')}><FinalGlyph /></span>
              <div>
                <div style={s.bodyTitle}>Proposal and deploy</div>
                <div style={s.bodyText}>Review the strategy, then confirm. Nothing runs until you press Deploy.</div>
              </div>
            </div>
            {finalStep}
          </>
        ) : (
          <>
            <div style={s.bodyHead}>
              <span style={s.bodyIcon(status(current))}><Glyph name={here} /></span>
              <div style={{ minWidth: 0 }}>
                <div style={s.bodyTitle}>
                  {AGENTS[here].label}
                  {agentSeconds(here, proposal.timings) !== null
                    ? <span style={s.time}>{formatDuration(agentSeconds(here, proposal.timings))}</span> : null}
                </div>
                <div style={{ ...s.bodyText, color: status(current) === 'failed' ? 'var(--red)' : 'var(--text)' }}>
                  {status(current) === 'failed' ? 'Stopped here, see the message below'
                    : status(current) === 'asking' ? 'Needs one detail before continuing'
                    : resultText(here, proposal)}
                </div>
              </div>
            </div>
            <AgentDetail agent={here} proposal={proposal} />
            {here === 'context' && (
              <MarketContextCard ctx={proposal.market_context} fallbackText={parseSummary(proposal.summary).marketTail} />
            )}
            {isStop && stopCard}
          </>
        )}

        <div style={s.nav}>
          {current > 0
            ? <button type="button" style={s.back} onClick={() => go(current - 1)}>← Back</button>
            : <span />}
          {nextKey && !isStop
            ? <button type="button" style={s.next} onClick={() => go(current + 1)}>Next: {nextLabel} →</button>
            : null}
        </div>
      </section>
    </div>
  )
}

const NODE = 46
const s = {
  wrap: { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 16px', borderBottom: '1px solid var(--border)' },
  title: { fontSize: 13, fontWeight: 600 },
  dim: { marginLeft: 10, fontSize: 11, fontWeight: 400, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' },
  chip: (tone) => ({
    fontSize: 11, padding: '3px 10px', borderRadius: 999,
    color: tone === 'ok' ? 'var(--accent)' : tone === 'bad' ? 'var(--red)' : 'var(--text)',
    background: tone === 'ok' ? 'var(--accent-soft)' : 'transparent',
    border: `1px solid ${tone === 'ok' ? 'var(--accent-dim)' : tone === 'bad' ? 'rgba(255,69,58,0.35)' : 'var(--border)'}`,
  }),
  chain: { display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '20px 12px 14px', borderBottom: '1px solid var(--border)' },
  stepWrap: { display: 'flex', alignItems: 'flex-start', position: 'relative', flexDirection: 'column', alignContent: 'center', width: 84, textAlign: 'center' },
  link: (reached) => ({ position: 'absolute', top: NODE / 2, right: '50%', width: '100%', height: 2, marginRight: NODE / 2, background: reached ? 'var(--accent-dim)' : 'var(--border)', zIndex: 0 }),
  node: (st, isCurrent, reached) => ({
    position: 'relative', zIndex: 1, width: NODE, height: NODE, borderRadius: '50%', alignSelf: 'center',
    display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--panel-raised)',
    cursor: reached ? 'pointer' : 'default',
    color: st === 'failed' ? 'var(--red)' : st === 'idle' ? 'var(--text-dim)' : st === 'asking' ? 'var(--text)' : 'var(--accent)',
    border: `1px solid ${st === 'failed' ? 'var(--red)' : st === 'idle' ? 'var(--border)' : st === 'asking' ? 'var(--text-dim)' : 'var(--accent-dim)'}`,
    opacity: st === 'idle' ? 0.5 : 1,
    boxShadow: isCurrent ? '0 0 0 3px var(--accent-soft), 0 0 0 4px var(--accent)' : 'none',
    padding: 0,
  }),
  badge: (st) => ({
    position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: '50%', fontSize: 10, fontWeight: 700, color: '#0a0a0a',
    display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--panel)',
    background: st === 'done' ? 'var(--accent)' : st === 'failed' ? 'var(--red)' : 'var(--text)',
  }),
  nodeLabel: (isCurrent, reached) => ({ marginTop: 8, fontSize: 11, alignSelf: 'center', color: isCurrent ? 'var(--text)' : reached ? 'var(--text-dim)' : '#5f5b57', fontWeight: isCurrent ? 600 : 400 }),
  body: { padding: '16px 18px 18px' },
  progress: { fontSize: 11, color: 'var(--text-dim)', marginBottom: 12 },
  bodyHead: { display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 4 },
  bodyIcon: (st) => ({
    width: 34, height: 34, flexShrink: 0, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'var(--panel-raised)', color: st === 'failed' ? 'var(--red)' : st === 'asking' ? 'var(--text)' : 'var(--accent)',
    border: `1px solid ${st === 'failed' ? 'var(--red)' : 'var(--accent-dim)'}`,
  }),
  bodyTitle: { fontSize: 15, fontWeight: 600 },
  time: { marginLeft: 10, fontSize: 11, fontWeight: 400, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' },
  bodyText: { fontSize: 13, lineHeight: 1.55, marginTop: 2 },
  nav: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--border-soft)' },
  back: { background: 'none', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', padding: '8px 14px', fontSize: 13, cursor: 'pointer' },
  next: { background: 'var(--accent)', border: 'none', borderRadius: 8, color: '#0a0a0a', padding: '9px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
}
