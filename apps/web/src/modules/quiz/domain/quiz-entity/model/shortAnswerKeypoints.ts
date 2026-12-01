/**
 * 简答「要点灯」：把参考答案拆成要点，看你写的答案命中了哪些。
 *
 * 只是给自评做参照（不替你判对错）：命中判断用字符二元组重合度，容忍同义改写里常见的「多字少字、换顺序」。
 */

export interface ShortAnswerKeypoint {
  text: string
  hit: boolean
}

const MAX_POINTS = 8
const LIST_MARKER = /(?:[（(]\d{1,2}[)）]|[①②③④⑤⑥⑦⑧⑨⑩]|(?:^|(?<=[\s；;，,。：:]))(?:\d{1,2}[.、．)）]|[一二三四五六七八九十][、.．]))\s*/gm

function normalize(text: string) {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

function bigrams(text: string): string[] {
  if (text.length < 2) return text ? [text] : []
  const grams: string[] = []
  for (let i = 0; i < text.length - 1; i += 1) grams.push(text.slice(i, i + 2))
  return grams
}

/** 拆要点：优先按编号 / 分号 / 换行；只有一整句时再按逗号切。 */
export function splitShortAnswerKeypoints(reference: string): string[] {
  const source = (reference || '').replace(/\r/g, '').trim()
  if (!source) return []
  let parts = source
    .replace(LIST_MARKER, '\n')
    .split(/\n+|[；;]|(?<=[。！？])/)
    .map((part) => part.replace(/^[：:，,、\s]+|[，,、。\s]+$/g, '').trim())
    .filter((part) => normalize(part).length >= 2)
  if (parts.length <= 1 && normalize(source).length > 28) {
    parts = source
      .split(/[，,、]/)
      .map((part) => part.replace(/[。\s]+$/g, '').trim())
      .filter((part) => normalize(part).length >= 2)
  }
  // 太碎就合并相邻短句，保证每个要点有意义。
  const merged: string[] = []
  for (const part of parts) {
    const last = merged[merged.length - 1]
    if (last && normalize(last).length < 4) merged[merged.length - 1] = `${last}，${part}`
    else merged.push(part)
  }
  return merged.slice(0, MAX_POINTS)
}

export function keypointHit(point: string, answer: string): boolean {
  const p = normalize(point)
  const a = normalize(answer)
  if (!p || !a) return false
  if (a.includes(p)) return true
  const grams = bigrams(p)
  if (grams.length === 0) return false
  const pool = new Set(bigrams(a))
  const matched = grams.filter((gram) => pool.has(gram)).length
  const threshold = p.length <= 6 ? 0.6 : 0.4
  return matched / grams.length >= threshold
}

export function gradeShortAnswerKeypoints(reference: string, answer: string): ShortAnswerKeypoint[] {
  return splitShortAnswerKeypoints(reference).map((text) => ({ text, hit: keypointHit(text, answer) }))
}

/** 按命中比例给一个建议自评（只是高亮建议，按哪个由你决定）。 */
export function suggestSelfRating(points: ShortAnswerKeypoint[]): 'remembered' | 'fuzzy' | 'forgot' {
  if (points.length === 0) return 'fuzzy'
  const ratio = points.filter((point) => point.hit).length / points.length
  if (ratio >= 0.7) return 'remembered'
  if (ratio >= 0.3) return 'fuzzy'
  return 'forgot'
}
