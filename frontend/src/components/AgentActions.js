import { createContext } from 'react'

// Lets a deep component (the candle list) ask the page to re-run the Dynamic Strategy Agent with corrections.
export const AgentActions = createContext({ onRefine: null, refining: false, refineError: null })
