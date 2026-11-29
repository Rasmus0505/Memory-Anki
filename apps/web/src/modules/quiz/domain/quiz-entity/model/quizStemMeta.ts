const LEADING_STEM_META_RE = /^\s*((?:【[^】]+】\s*)+)([\s\S]*)$/

export interface ParsedQuizStem {
  /** Leading bracketed metadata tags such as `【丹丹老师｜自命题】`. */
  metaTags: string[]
  /** Remaining question body with leading whitespace trimmed. */
  body: string
}

/**
 * Splits leading full-width bracketed metadata prefixes (e.g. `【丹丹老师｜自命题】`)
 * from a question stem so UI surfaces can fold them behind a hover indicator
 * without mutating the underlying question text.
 */
export function splitQuizStemMeta(stem: string | null | undefined): ParsedQuizStem {
  const raw = String(stem ?? '')
  const match = raw.match(LEADING_STEM_META_RE)
  if (!match) {
    return { metaTags: [], body: raw }
  }
  const body = match[2].trimStart()
  if (!body) {
    return { metaTags: [], body: raw }
  }
  const metaTags = match[1].match(/【[^】]+】/g) ?? []
  return { metaTags, body }
}
