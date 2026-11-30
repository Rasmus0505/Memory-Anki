export type PracticeParagraphToken =
  | {
      kind: 'word'
      text: string
      cleanKey: string
      tokenIndex: number
      sentenceIndex: number
    }
  | {
      kind: 'blank'
      blankNumber: number
      raw: string
      tokenIndex: number
      sentenceIndex: number
    }
  | {
      kind: 'gap'
      text: string
      sentenceIndex: number
    }

export interface ParsedSentence {
  sentenceIndex: number
  text: string
  startTokenIndex: number
  endTokenIndex: number
  tokens: PracticeParagraphToken[]
}

const BLANK_OR_WORD_RE =
  /(__+(\d+)__+|_(\d+)_|\(\s*(\d+)\s*\)|\[\s*(\d+)\s*\]|\{(\d+)\})|([A-Za-z]+(?:['’-][A-Za-z]+)*)/g

const SENTENCE_SPLIT_RE = /[^.!?。！？]+(?:[.!?。！？]+["'”’)\]]*|$)/g

/** Split a paragraph into sentences with deterministic word/blank token indices for zero-drag touch selection. */
export function parseParagraphSentences(paragraph: string): ParsedSentence[] {
  const rawSentences = (paragraph.match(SENTENCE_SPLIT_RE) || [paragraph])
    .map((s) => s)
    .filter((s) => s.length > 0)

  let nextTokenIndex = 0
  const sentences: ParsedSentence[] = []

  rawSentences.forEach((rawSentence, sentenceIndex) => {
    const tokens: PracticeParagraphToken[] = []
    let cursor = 0
    const startTokenIndex = nextTokenIndex

    BLANK_OR_WORD_RE.lastIndex = 0
    let match = BLANK_OR_WORD_RE.exec(rawSentence)
    while (match) {
      if (match.index > cursor) {
        tokens.push({
          kind: 'gap',
          text: rawSentence.slice(cursor, match.index),
          sentenceIndex,
        })
      }

      const blankNumStr = match[2] || match[3] || match[4] || match[5] || match[6]
      if (blankNumStr) {
        tokens.push({
          kind: 'blank',
          blankNumber: Number(blankNumStr),
          raw: match[0],
          tokenIndex: nextTokenIndex,
          sentenceIndex,
        })
        nextTokenIndex += 1
      } else if (match[7]) {
        const word = match[7]
        tokens.push({
          kind: 'word',
          text: word,
          cleanKey: word.toLowerCase(),
          tokenIndex: nextTokenIndex,
          sentenceIndex,
        })
        nextTokenIndex += 1
      }

      cursor = match.index + match[0].length
      match = BLANK_OR_WORD_RE.exec(rawSentence)
    }

    if (cursor < rawSentence.length) {
      tokens.push({
        kind: 'gap',
        text: rawSentence.slice(cursor),
        sentenceIndex,
      })
    }

    const endTokenIndex = Math.max(startTokenIndex, nextTokenIndex - 1)
    sentences.push({
      sentenceIndex,
      text: rawSentence.trim(),
      startTokenIndex,
      endTokenIndex,
      tokens,
    })
  })

  return sentences
}

/** Extract readable span text from a parsed paragraph between two inclusive token indices. */
export function extractSpanText(
  sentences: ParsedSentence[],
  startTokenIndex: number,
  endTokenIndex: number,
): string {
  const lo = Math.min(startTokenIndex, endTokenIndex)
  const hi = Math.max(startTokenIndex, endTokenIndex)
  const parts: string[] = []
  let capturing = false

  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (token.kind === 'gap') {
        if (capturing) parts.push(token.text)
        continue
      }
      if (token.tokenIndex === lo) capturing = true
      if (capturing) {
        parts.push(token.kind === 'word' ? token.text : `(${token.blankNumber})`)
      }
      if (token.tokenIndex === hi) {
        capturing = false
      }
    }
  }
  return parts.join('').replace(/\s+/g, ' ').trim()
}

/** Tokenize a single sentence for `span_select` drills (0-indexed word tokens). */
export function tokenizeSpanDrillText(text: string): Array<{
  kind: 'word' | 'gap'
  text: string
  wordIndex?: number
}> {
  const result: Array<{ kind: 'word' | 'gap'; text: string; wordIndex?: number }> = []
  const wordRe = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g
  let cursor = 0
  let wordIndex = 0
  let match = wordRe.exec(text)
  while (match) {
    if (match.index > cursor) {
      result.push({ kind: 'gap', text: text.slice(cursor, match.index) })
    }
    result.push({ kind: 'word', text: match[0], wordIndex })
    wordIndex += 1
    cursor = match.index + match[0].length
    match = wordRe.exec(text)
  }
  if (cursor < text.length) {
    result.push({ kind: 'gap', text: text.slice(cursor) })
  }
  return result
}

/** Split a paragraph into clean sentences for `span_select` sentence-evidence drills. */
export function splitDrillSentences(text: string): string[] {
  return (text.match(SENTENCE_SPLIT_RE) || [text]).map((s) => s.trim()).filter(Boolean)
}
