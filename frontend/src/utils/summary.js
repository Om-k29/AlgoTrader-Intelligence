// The backend sends one text blob. These helpers split it into the strategy proposal part,
// the generated code, and the (advisory) market-context tail so the UI can show them separately.

export function parseSummary(summary) {
  const text = summary || ''
  const marketIdx = text.indexOf('\n\nMarket Context')
  const main = marketIdx === -1 ? text : text.slice(0, marketIdx)
  const marketTail = marketIdx === -1 ? '' : text.slice(marketIdx).trim()

  const codeMarker = '\nGenerated code:\n'
  const codeIdx = main.indexOf(codeMarker)
  const specPart = codeIdx === -1 ? main : main.slice(0, codeIdx)
  const code = codeIdx === -1 ? '' : main.slice(codeIdx + codeMarker.length).trim()

  const rows = specPart.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const i = line.indexOf(':')
    if (i === -1) return { label: '', value: line, custom: false }
    const label = line.slice(0, i).trim()
    let value = line.slice(i + 1).trim()
    const custom = /\(custom\)\s*$/.test(value)
    if (custom) value = value.replace(/\s*\(custom\)\s*$/, '')
    return { label, value, custom }
  })
  return { rows, code, marketTail }
}
