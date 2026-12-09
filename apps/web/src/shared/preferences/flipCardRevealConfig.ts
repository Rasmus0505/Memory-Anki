export type RevealGranularity = 'single' | 'level'
export type RevealStage = 'two-step' | 'direct'
export type FlipCardEditScope = 'unit' | 'palace'

export interface FlipCardRevealConfig {
  granularity: RevealGranularity
  stage: RevealStage
  /** Double-click blank canvas edit: current unit spine or the whole palace. */
  editScope?: FlipCardEditScope
  enterRevealFollow?: boolean
  autoAdvanceOnRate?: boolean
}

export const DEFAULT_FLIP_CARD_REVEAL_CONFIG: FlipCardRevealConfig = {
  granularity: 'level',
  stage: 'two-step',
  editScope: 'unit',
  enterRevealFollow: true,
  autoAdvanceOnRate: false,
}

export function sanitizeFlipCardRevealConfig(value: unknown): FlipCardRevealConfig {
  const raw = value && typeof value === 'object' ? value as Partial<Record<keyof FlipCardRevealConfig, unknown>> : {}
  return {
    granularity: raw.granularity === 'single' ? 'single' : 'level',
    stage: raw.stage === 'direct' ? 'direct' : 'two-step',
    editScope: raw.editScope === 'palace' ? 'palace' : 'unit',
    enterRevealFollow: raw.enterRevealFollow !== false,
    autoAdvanceOnRate: raw.autoAdvanceOnRate === true,
  }
}
