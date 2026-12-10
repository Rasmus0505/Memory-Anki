/** 英语一个入口，三块内容；`/english` 回到上次用的那一块。 */
export const ENGLISH_ZONE_TARGETS = {
  practice: '/english/practice',
  listening: '/english/listening',
  cloze: '/english/cloze',
} as const

export type EnglishZone = keyof typeof ENGLISH_ZONE_TARGETS

const LAST_ZONE_KEY = 'memory-anki:english-last-zone'

export function rememberEnglishZone(zone: EnglishZone) {
  try { window.localStorage.setItem(LAST_ZONE_KEY, zone) } catch { /* private mode */ }
}

export function readLastEnglishZoneTarget(): string {
  try {
    const saved = window.localStorage.getItem(LAST_ZONE_KEY)
    if (saved && saved in ENGLISH_ZONE_TARGETS) return ENGLISH_ZONE_TARGETS[saved as EnglishZone]
  } catch { /* private mode */ }
  return ENGLISH_ZONE_TARGETS.practice
}
