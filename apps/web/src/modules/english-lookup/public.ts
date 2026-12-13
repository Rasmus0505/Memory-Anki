export { useEnglishLookup, type EnglishLookupController } from './useEnglishLookup'
export { EnglishLookupPanel } from './EnglishLookupPanel'
export { LookupAnchor } from './LookupAnchor'
export { getLookupAudioManager, LookupAudioManager } from './audioManager'
export {
  normalizeLookupQuery,
  countLookupWords,
  isValidLookupQuery,
  preferredAudioUrl,
  lookupVoiceUrl,
} from './normalize'
export type {
  EnglishLookupSearchResponse,
  EnglishLookupPanelState,
  LookupAnchorState,
  HtmlDictResult,
  DictCardHeight,
  LookupDictId,
} from './types'
export {
  LOOKUP_PANEL_WIDTH,
  OXFORD_HALF_PX,
  BING_HALF_PX,
  COLLINS_HALF_PX,
} from './types'
