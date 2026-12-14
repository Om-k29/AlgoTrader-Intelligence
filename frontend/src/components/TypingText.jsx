import { useEffect, useState } from 'react'

export default function TypingText({ text, speed = 8 }) {
  const [shown, setShown] = useState('')

  useEffect(() => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      setShown(text)
      return
    }
    setShown('')
    let i = 0
    const id = setInterval(() => {
      i += 3
      setShown(text.slice(0, i))
      if (i >= text.length) clearInterval(id)
    }, speed)
    return () => clearInterval(id)
  }, [text, speed])

  return <pre style={s.pre}>{shown}<span style={s.cursor}>▍</span></pre>
}

const s = {
  pre: {
    fontFamily: 'var(--font-mono)', fontSize: 13, lineHeight: 1.65, color: 'var(--text)',
    whiteSpace: 'pre-wrap', margin: 0, background: 'var(--panel-raised)', padding: 14,
    borderRadius: 4, border: '1px solid var(--border)', maxHeight: 340, overflowY: 'auto',
  },
  cursor: { color: 'var(--amber)', animation: 'blink 1s step-start infinite' },
}
