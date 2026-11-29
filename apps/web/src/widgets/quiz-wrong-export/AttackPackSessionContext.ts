import { createContext } from 'react'

/** Route every copy menu in a quiz window through its own persisted batch session. */
export const AttackPackSessionContext = createContext<(() => void) | null>(null)
