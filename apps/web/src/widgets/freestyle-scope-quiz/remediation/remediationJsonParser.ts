import { EXTERNAL_AI_REMEDIATION_SOURCE_KIND } from '@/modules/quiz/public'
import type {
  FreestyleCard,
  PalaceQuizOption,
  PalaceQuizQuestion,
  PalaceQuizQuestionDraft,
} from '@/shared/api/contracts'
import {
  parseDiagnosisEntryRecord,
  type RemediationDiagnosisEntry,
} from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { RemediationPromptStrategy } from '@/widgets/quiz-wrong-export/remediationPrompts'
import type { QuizUnitBindingData } from '../quizUnitBindingData'

export interface RemediationQuestionMeta {
  round: number
  tier: string
  derivedFromQuestionId: number | null
  rootSourceId?: number | null
  targetNodeId: string
  unitId: string
  cardId: string
  palaceId: number
  trapNote: string
  promptStrategy: RemediationPromptStrategy
  savedQuestionId: number | null
  coveredNodes?: string[]
  isPreview?: boolean
}

export interface RemediationQuestionItem extends PalaceQuizQuestion {
  remediationMeta: RemediationQuestionMeta
}

export interface RemediationParseError {
  index: number
  message: string
}

export interface RemediationParseResult {
  items: RemediationQuestionItem[]
  diagnoses: RemediationDiagnosisEntry[]
  errors: RemediationParseError[]
  rawArrayCount: number
  envelopeDetected?: boolean
}

let lastTemporaryId = 0

function tryParseJson(candidate: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(candidate) }
  } catch {
    return { ok: false }
  }
}

export function extractParsedJsonRoot(rawText: string): unknown | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fenced?.[1]?.trim() || trimmed

  const direct = tryParseJson(body)
  if (direct.ok) return direct.value

  const firstObj = body.indexOf('{')
  const lastObj = body.lastIndexOf('}')
  const firstArr = body.indexOf('[')
  const lastArr = body.lastIndexOf(']')

  const candidates: string[] = []
  const preferObject = firstObj >= 0 && lastObj > firstObj && (firstArr < 0 || firstObj < firstArr)
  if (preferObject) {
    candidates.push(body.slice(firstObj, lastObj + 1))
    if (firstArr >= 0 && lastArr > firstArr) candidates.push(body.slice(firstArr, lastArr + 1))
  } else {
    if (firstArr >= 0 && lastArr > firstArr) candidates.push(body.slice(firstArr, lastArr + 1))
    if (firstObj >= 0 && lastObj > firstObj) candidates.push(body.slice(firstObj, lastObj + 1))
  }

  for (const candidate of candidates) {
    const attempt = tryParseJson(candidate)
    if (attempt.ok) return attempt.value
  }
  return null
}

function normalizeOptions(rawOptions: unknown): PalaceQuizOption[] {
  if (!Array.isArray(rawOptions)) return []
  return rawOptions
    .map((entry, idx) => {
      if (typeof entry === 'string') {
        const key = String.fromCharCode(65 + idx)
        return { id: key, text: entry.trim() }
      }
      if (!entry || typeof entry !== 'object') return null
      const record = entry as Record<string, unknown>
      const id = String(record.key ?? record.id ?? String.fromCharCode(65 + idx)).trim().toUpperCase()
      const text = String(record.text ?? record.content ?? '').trim()
      if (!id || !text) return null
      return { id, text }
    })
    .filter((item): item is PalaceQuizOption => Boolean(item))
}

function normalizeAnswerList(rawAnswer: unknown): string[] {
  if (Array.isArray(rawAnswer)) {
    return rawAnswer.map((item) => String(item).trim()).filter(Boolean)
  }
  if (typeof rawAnswer === 'boolean') {
    return [rawAnswer ? 'true' : 'false']
  }
  if (typeof rawAnswer === 'string' && rawAnswer.trim()) {
    return [rawAnswer.trim()]
  }
  return []
}

export interface KnownRemediationUnit {
  unitId: string
  palaceId: number
  title: string
  palaceTitle?: string
}

function resolveCardTitle(card: Extract<FreestyleCard, { type: 'mindmap_branch' }>): string {
  return (
    card.context_path.find((node) => node.uid === card.anchor_uid)?.text
    || card.context_path.at(-1)?.text
    || card.palace_title
    || ''
  )
}

function normalizeUnitLookup(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

function parseVirtualPalaceUnitId(unitId: string | null | undefined): number | null {
  if (!unitId) return null
  const match = unitId.match(/^(?:quiz-palace|palace):(\d+)$/)
  if (!match) return null
  const parsed = Number(match[1])
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

interface CandidateUnitEntry {
  unitId: string
  palaceId: number
  title: string
  palaceTitle: string
  card?: Extract<FreestyleCard, { type: 'mindmap_branch' }>
}

function findUnitByHint(
  pool: readonly CandidateUnitEntry[],
  rawUnitHint: string,
  requiredPalaceId: number | null,
): CandidateUnitEntry | undefined {
  const key = normalizeUnitLookup(rawUnitHint)
  if (!key) return undefined
  const scoped = requiredPalaceId ? pool.filter((u) => u.palaceId === requiredPalaceId) : pool
  const exact = scoped.find((u) => (
    u.unitId === rawUnitHint
    || normalizeUnitLookup(u.title) === key
    || (Boolean(u.palaceTitle) && normalizeUnitLookup(u.palaceTitle) === key)
  ))
  if (exact) return exact
  if (key.length < 2) return undefined
  return scoped.find((u) => {
    const title = normalizeUnitLookup(u.title)
    const palaceTitle = normalizeUnitLookup(u.palaceTitle)
    return (
      (title.length >= 2 && (title.includes(key) || key.includes(title)))
      || (palaceTitle.length >= 2 && (palaceTitle.includes(key) || key.includes(palaceTitle)))
    )
  })
}

function resolveUnitAndPalace({
  rawPalaceId,
  rawUnitHint,
  targetNodeId,
  derivedFromQuestionId,
  cards,
  knownUnits,
  allowedUnitIds,
  bindingData,
  mainQuestions,
  fallbackPalaceId,
  fallbackUnitId,
}: {
  rawPalaceId: number | null
  rawUnitHint?: string
  targetNodeId: string
  derivedFromQuestionId: number | null
  cards: readonly FreestyleCard[]
  knownUnits?: readonly KnownRemediationUnit[]
  allowedUnitIds?: readonly string[]
  bindingData: QuizUnitBindingData | null
  mainQuestions: readonly PalaceQuizQuestion[]
  fallbackPalaceId: number | null
  fallbackUnitId?: string | null
}): { palaceId: number; unitId: string; cardId: string; resolvedNodeId: string; rootSourceId: number | null } {
  const branchCards = cards.filter(
    (c): c is Extract<FreestyleCard, { type: 'mindmap_branch' }> => c.type === 'mindmap_branch' && Boolean(c.unit_id),
  )

  const unitMap = new Map<string, CandidateUnitEntry>()
  for (const card of branchCards) {
    if (!unitMap.has(card.unit_id)) {
      unitMap.set(card.unit_id, {
        unitId: card.unit_id,
        palaceId: card.palace_id,
        title: resolveCardTitle(card),
        palaceTitle: card.palace_title || '',
        card,
      })
    }
  }
  for (const unit of knownUnits ?? []) {
    const existing = unitMap.get(unit.unitId)
    if (existing) {
      if (!existing.title && unit.title) existing.title = unit.title
      if (!existing.palaceTitle && unit.palaceTitle) existing.palaceTitle = unit.palaceTitle
    } else if (unit.unitId && unit.palaceId > 0) {
      unitMap.set(unit.unitId, {
        unitId: unit.unitId,
        palaceId: unit.palaceId,
        title: unit.title || '',
        palaceTitle: unit.palaceTitle || '',
      })
    }
  }
  const allUnits = [...unitMap.values()]
  const allowedSet = allowedUnitIds && allowedUnitIds.length > 0 ? new Set(allowedUnitIds) : null
  const preferredUnits = allowedSet ? allUnits.filter((u) => allowedSet.has(u.unitId)) : []

  const origin = mainQuestions.find((q) => q.id === derivedFromQuestionId) as RemediationQuestionItem | undefined
  if (origin?.remediationMeta) {
    const meta = origin.remediationMeta
    return {
      palaceId: meta.palaceId,
      unitId: meta.unitId,
      cardId: meta.cardId,
      resolvedNodeId: meta.targetNodeId,
      rootSourceId: meta.rootSourceId ?? meta.derivedFromQuestionId ?? origin.id,
    }
  }
  let nodeId = targetNodeId
  let palaceId = rawPalaceId ?? 0

  if ((!nodeId || !palaceId) && derivedFromQuestionId != null) {
    const edge = bindingData?.bindings.find((b) => b.question_id === derivedFromQuestionId)
    if (edge) {
      if (!nodeId) nodeId = edge.node_uid
      if (!palaceId) palaceId = edge.target_palace_id ?? edge.palace_id ?? 0
    }
    if (!palaceId) {
      const originQ = mainQuestions.find((q) => q.id === derivedFromQuestionId)
      if (originQ?.palace_id) palaceId = originQ.palace_id
    }
  }

  let matchedUnit: CandidateUnitEntry | undefined
  if (rawUnitHint) {
    if (preferredUnits.length > 0) {
      matchedUnit = findUnitByHint(preferredUnits, rawUnitHint, palaceId || null)
    }
    if (!matchedUnit) {
      matchedUnit = findUnitByHint(allUnits, rawUnitHint, palaceId || null)
    }
  }

  if (!matchedUnit && nodeId) {
    const searchCards = preferredUnits.length > 0
      ? preferredUnits.map((u) => u.card).filter((c): c is NonNullable<typeof c> => Boolean(c))
      : branchCards
    const findByNode = (list: readonly Extract<FreestyleCard, { type: 'mindmap_branch' }>[]) =>
      list.find((c) => {
        if (palaceId && c.palace_id !== palaceId) return false
        const members = bindingData?.members[c.unit_id] ?? c.node_uids
        return members.includes(nodeId)
      })
    const matchedCard = findByNode(searchCards) ?? (searchCards !== branchCards ? findByNode(branchCards) : undefined)
    if (matchedCard) matchedUnit = unitMap.get(matchedCard.unit_id)
  }

  if (!matchedUnit && fallbackUnitId) {
    matchedUnit = unitMap.get(fallbackUnitId)
    if (!matchedUnit) {
      const virtualPalaceId = parseVirtualPalaceUnitId(fallbackUnitId)
      if (virtualPalaceId != null && (!palaceId || palaceId === virtualPalaceId)) {
        const resolvedPalaceId = palaceId || virtualPalaceId
        return {
          palaceId: resolvedPalaceId,
          unitId: fallbackUnitId,
          cardId: '',
          resolvedNodeId: nodeId || bindingData?.roots[resolvedPalaceId] || '',
          rootSourceId: derivedFromQuestionId,
        }
      }
    }
  }

  if (!palaceId && matchedUnit) {
    palaceId = matchedUnit.palaceId
  }

  if (!palaceId) {
    palaceId = preferredUnits[0]?.palaceId ?? fallbackPalaceId ?? allUnits[0]?.palaceId ?? 0
  }

  if (!matchedUnit && palaceId) {
    matchedUnit = preferredUnits.find((u) => u.palaceId === palaceId)
      ?? allUnits.find((u) => u.palaceId === palaceId)
  }
  if (!matchedUnit) {
    matchedUnit = preferredUnits[0] ?? allUnits[0]
  }

  if (!palaceId && matchedUnit) palaceId = matchedUnit.palaceId
  if (!nodeId && matchedUnit?.card) nodeId = matchedUnit.card.anchor_uid || bindingData?.roots[palaceId] || ''
  if (!nodeId && palaceId) nodeId = bindingData?.roots[palaceId] || ''

  return {
    palaceId,
    unitId: matchedUnit?.unitId ?? fallbackUnitId ?? `palace:${palaceId || 'unknown'}`,
    cardId: matchedUnit?.card?.id ?? '',
    resolvedNodeId: nodeId,
    rootSourceId: derivedFromQuestionId,
  }
}

const QUESTION_TYPE_ALIAS: Record<string, string> = {
  sc: 'single_choice',
  mc: 'multiple_choice',
  tf: 'true_false',
  match: 'matching',
  cat: 'categorization',
  order: 'ordering',
  stmt: 'statement_set',
  cloze: 'cloze_choice',
}

const TIER_ALIAS: Record<string, string> = {
  L1: 'L1_anchor',
  L2: 'L2_discriminate',
  L3: 'L3_transfer',
}

function parseBoolFlag(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1' || value === 'true' || value === '对') return true
  if (value === 0 || value === '0' || value === 'false' || value === '错') return false
  return null
}

function normalizeInlineClozeTemplate(
  rawTemplate: string,
  rawBlanks: unknown,
  rawBank: unknown,
  rawDistractors: unknown,
): { template: string; blanks: Array<{ id: string; answer: string }>; wordBank: string[] } {
  const extraBank = [
    ...(Array.isArray(rawBank) ? rawBank : []),
    ...(Array.isArray(rawDistractors) ? rawDistractors : []),
  ]
    .map((w) => String(w).trim())
    .filter(Boolean)

  if (Array.isArray(rawBlanks) && rawBlanks.length > 0) {
    const blanks = rawBlanks
      .map((b, bIdx) => {
        if (typeof b === 'string' && b.trim()) {
          return { id: `${bIdx + 1}`, answer: b.trim() }
        }
        if (!b || typeof b !== 'object') return null
        const rec = b as Record<string, unknown>
        const answer = String(rec.answer ?? '').trim()
        if (!answer) return null
        return { id: String(rec.id ?? `${bIdx + 1}`).trim(), answer }
      })
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
    return {
      template: rawTemplate,
      blanks,
      wordBank: [...new Set([...blanks.map((b) => b.answer), ...extraBank])],
    }
  }

  const blanks: Array<{ id: string; answer: string }> = []
  let idx = 0
  const template = rawTemplate.replace(/\{\{([^{}]+)\}\}/g, (_match, inner: string) => {
    const answer = String(inner).trim()
    if (!answer) return _match
    idx += 1
    const id = `${idx}`
    blanks.push({ id, answer })
    return `{{${id}}}`
  })
  return {
    template,
    blanks,
    wordBank: [...new Set([...blanks.map((b) => b.answer), ...extraBank])],
  }
}

export function parseExternalAiRemediationJson(
  rawText: string,
  context: {
    roundNumber: number
    promptStrategy: RemediationPromptStrategy
    cards: readonly FreestyleCard[]
    knownUnits?: readonly KnownRemediationUnit[]
    allowedUnitIds?: readonly string[]
    bindingData: QuizUnitBindingData | null
    mainQuestions: readonly PalaceQuizQuestion[]
    fallbackPalaceId: number | null
    fallbackUnitId?: string | null
    isPreview?: boolean
    nextTempId?: () => number
  },
): RemediationParseResult {
  const root = extractParsedJsonRoot(rawText)
  if (root == null) {
    return {
      items: [],
      diagnoses: [],
      errors: [{ index: 0, message: '无法解析 JSON，请确认 AI 输出包含完整的 {"d":[...],"q":[...]} 对象或 [...] 数组。' }],
      rawArrayCount: 0,
      envelopeDetected: false,
    }
  }

  let rawQuestionList: unknown = null
  let rawDiagnosisList: unknown = null
  let envelopeDetected = false

  if (Array.isArray(root)) {
    rawQuestionList = root
  } else if (typeof root === 'object') {
    const rec = root as Record<string, unknown>
    rawQuestionList = rec.q ?? rec.questions ?? rec.items ?? null
    rawDiagnosisList = rec.d ?? rec.diagnosis ?? rec.diagnoses ?? rec.summary ?? null
    envelopeDetected = rawQuestionList != null
  }

  if (!Array.isArray(rawQuestionList)) {
    return {
      items: [],
      diagnoses: [],
      errors: [{ index: 0, message: '根节点必须是 {"d":[...],"q":[...]} 对象或题目数组 [...] 。' }],
      rawArrayCount: 0,
      envelopeDetected,
    }
  }

  const branchCards = context.cards.filter(
    (c): c is Extract<FreestyleCard, { type: 'mindmap_branch' }> => c.type === 'mindmap_branch' && Boolean(c.unit_id),
  )

  const diagnoses: RemediationDiagnosisEntry[] = []
  if (Array.isArray(rawDiagnosisList)) {
    rawDiagnosisList.forEach((rawDiag, idx) => {
      const parsedEntry = parseDiagnosisEntryRecord(rawDiag, context.roundNumber, idx)
      if (!parsedEntry) return
      const key = normalizeUnitLookup(parsedEntry.unitTitle)
      const matched = branchCards.find((c) => {
        const title = normalizeUnitLookup(resolveCardTitle(c))
        return c.unit_id === parsedEntry.unitId || (Boolean(title) && (title === key || title.includes(key) || key.includes(title)))
      })
      diagnoses.push({
        ...parsedEntry,
        unitId: parsedEntry.unitId ?? matched?.unit_id ?? null,
        palaceId: parsedEntry.palaceId ?? matched?.palace_id ?? context.fallbackPalaceId,
      })
    })
  }

  let localTempId = Math.min(-Date.now(), ...context.mainQuestions.map((q) => q.id).filter((id) => id < 0))
  const allocId = context.nextTempId ?? (() => {
    localTempId = Math.min(localTempId, lastTemporaryId) - 1
    lastTemporaryId = localTempId
    return localTempId
  })

  const items: RemediationQuestionItem[] = []
  const errors: RemediationParseError[] = []
  const nowIso = new Date().toISOString()

  rawQuestionList.forEach((rawItem, idx) => {
    if (!rawItem || typeof rawItem !== 'object') {
      errors.push({ index: idx + 1, message: `第 ${idx + 1} 项不是合法对象。` })
      return
    }
    const obj = rawItem as Record<string, unknown>
    const stem = String(obj.stem ?? obj.q ?? '').trim()
    if (!stem) {
      errors.push({ index: idx + 1, message: `第 ${idx + 1} 题缺少题干（stem）。` })
      return
    }

    const rawTypeInput = String(obj.type ?? obj.question_type ?? 'single_choice').trim().toLowerCase()
    const rawType = QUESTION_TYPE_ALIAS[rawTypeInput] ?? rawTypeInput
    let questionType: PalaceQuizQuestion['question_type'] = 'multiple_choice'
    let options: PalaceQuizOption[] = []
    let answerPayload: PalaceQuizQuestion['answer_payload']

    if (rawType === 'matching') {
      const rawPairs = Array.isArray(obj.pairs) ? obj.pairs : []
      const pairs = rawPairs
        .map((p, pIdx) => {
          if (Array.isArray(p) && p.length >= 2) {
            const left = String(p[0] ?? '').trim()
            const right = String(p[1] ?? '').trim()
            if (!left || !right) return null
            return { left_id: `L${pIdx + 1}`, left, right_id: `R${pIdx + 1}`, right }
          }
          if (!p || typeof p !== 'object') return null
          const rec = p as Record<string, unknown>
          const left = String(rec.left ?? '').trim()
          const right = String(rec.right ?? '').trim()
          if (!left || !right) return null
          return {
            left_id: String(rec.left_id ?? `L${pIdx + 1}`).trim(),
            left,
            right_id: String(rec.right_id ?? `R${pIdx + 1}`).trim(),
            right,
          }
        })
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
      if (pairs.length < 2) {
        errors.push({ index: idx + 1, message: `第 ${idx + 1} 题（连线）有效配对少于 2 组。` })
        return
      }
      questionType = 'matching'
      answerPayload = { pairs }
    } else if (rawType === 'categorization') {
      let categories: Array<{ id: string; name: string }> = []
      let items: Array<{ id: string; text: string; category_id: string }> = []
      if (obj.groups && typeof obj.groups === 'object' && !Array.isArray(obj.groups)) {
        let itemSeq = 0
        Object.entries(obj.groups as Record<string, unknown>).forEach(([catName, rawMembers], cIdx) => {
          const name = catName.trim()
          if (!name || !Array.isArray(rawMembers)) return
          const catId = `cat_${cIdx + 1}`
          categories.push({ id: catId, name })
          for (const member of rawMembers) {
            const text = String(member ?? '').trim()
            if (!text) continue
            itemSeq += 1
            items.push({ id: `item_${itemSeq}`, text, category_id: catId })
          }
        })
      } else {
        const rawCats = Array.isArray(obj.categories) ? obj.categories : []
        const rawItems = Array.isArray(obj.items) ? obj.items : []
        categories = rawCats
          .map((c, cIdx) => {
            if (!c || typeof c !== 'object') return null
            const rec = c as Record<string, unknown>
            const id = String(rec.id ?? `cat_${cIdx + 1}`).trim()
            const name = String(rec.name ?? rec.text ?? '').trim()
            return id && name ? { id, name } : null
          })
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
        const catIds = new Set(categories.map((c) => c.id))
        items = rawItems
          .map((it, iIdx) => {
            if (!it || typeof it !== 'object') return null
            const rec = it as Record<string, unknown>
            const id = String(rec.id ?? `item_${iIdx + 1}`).trim()
            const text = String(rec.text ?? '').trim()
            const category_id = String(rec.category_id ?? '').trim()
            return id && text && catIds.has(category_id) ? { id, text, category_id } : null
          })
          .filter((it): it is NonNullable<typeof it> => Boolean(it))
      }
      if (categories.length < 2 || items.length < 2) {
        errors.push({ index: idx + 1, message: `第 ${idx + 1} 题（归类）分类或待分项不足 2 个。` })
        return
      }
      questionType = 'categorization'
      answerPayload = { categories, items }
    } else if (rawType === 'ordering') {
      const rawSequence = Array.isArray(obj.order) ? obj.order : Array.isArray(obj.items) ? obj.items : []
      const items = rawSequence
        .map((it, iIdx) => {
          if (typeof it === 'string') {
            const text = it.trim()
            return text ? { id: `o_${iIdx + 1}`, text } : null
          }
          if (!it || typeof it !== 'object') return null
          const rec = it as Record<string, unknown>
          const id = String(rec.id ?? `o_${iIdx + 1}`).trim()
          const text = String(rec.text ?? '').trim()
          return id && text ? { id, text } : null
        })
        .filter((it): it is NonNullable<typeof it> => Boolean(it))
      const rawOrder = Array.isArray(obj.correct_order_ids)
        ? obj.correct_order_ids.map((id) => String(id).trim()).filter(Boolean)
        : items.map((it) => it.id)
      if (items.length < 2 || rawOrder.length !== items.length) {
        errors.push({ index: idx + 1, message: `第 ${idx + 1} 题（排序）项目或顺序不完整。` })
        return
      }
      questionType = 'ordering'
      answerPayload = { items, correct_order_ids: rawOrder }
    } else if (rawType === 'statement_set') {
      const rawStmts = Array.isArray(obj.statements) ? obj.statements : []
      const statements = rawStmts
        .map((s, sIdx) => {
          if (Array.isArray(s) && s.length >= 2) {
            const text = String(s[0] ?? '').trim()
            const isTrue = parseBoolFlag(s[1])
            if (!text || isTrue == null) return null
            return {
              id: `stmt_${sIdx + 1}`,
              text,
              is_true: isTrue,
              correction: String(s[2] ?? '').trim(),
            }
          }
          if (!s || typeof s !== 'object') return null
          const rec = s as Record<string, unknown>
          const text = String(rec.text ?? '').trim()
          const isTrue = parseBoolFlag(rec.is_true)
          if (!text || isTrue == null) return null
          return {
            id: String(rec.id ?? `stmt_${sIdx + 1}`).trim(),
            text,
            is_true: isTrue,
            correction: String(rec.correction ?? '').trim(),
          }
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
      if (statements.length < 2) {
        errors.push({ index: idx + 1, message: `第 ${idx + 1} 题（连判组）有效陈述少于 2 条。` })
        return
      }
      questionType = 'statement_set'
      answerPayload = { statements }
    } else if (rawType === 'cloze_choice') {
      const rawTemplate = String(obj.template ?? '').trim()
      const { template, blanks, wordBank } = normalizeInlineClozeTemplate(
        rawTemplate,
        obj.blanks,
        obj.word_bank,
        obj.distractors,
      )
      if (!template || blanks.length === 0) {
        errors.push({ index: idx + 1, message: `第 ${idx + 1} 题（词卡填空）缺少 template 或 blanks。` })
        return
      }
      questionType = 'cloze_choice'
      answerPayload = { template, blanks, word_bank: wordBank }
    } else {
      const answers = normalizeAnswerList(obj.answer ?? obj.a)
      if (answers.length === 0) {
        errors.push({ index: idx + 1, message: `第 ${idx + 1} 题缺少答案（answer）。` })
        return
      }
      if (rawType === 'true_false') {
        questionType = 'true_false'
        const rawBool = answers[0].toLowerCase()
        const boolVal = rawBool === 'true' || rawBool === '对' || rawBool === '正确' || rawBool === 'a' || rawBool === '1'
        const falseExp = String(obj.false_exp ?? obj.false_explanation ?? '').trim()
        answerPayload = falseExp
          ? { correct_answer: boolVal, false_explanation: falseExp }
          : { correct_answer: boolVal }
      } else {
        options = normalizeOptions(obj.options ?? obj.o)
        if (options.length < 2) {
          errors.push({ index: idx + 1, message: `第 ${idx + 1} 题选项少于 2 个。` })
          return
        }
        const validKeys = new Set(options.map((o) => o.id))
        const normalizedKeys = answers.map((a) => a.toUpperCase()).filter((k) => validKeys.has(k))
        if (normalizedKeys.length === 0) {
          errors.push({ index: idx + 1, message: `第 ${idx + 1} 题答案「${answers.join(',')}」不在选项中。` })
          return
        }
        if (rawType === 'multiple_choice' && normalizedKeys.length >= 2) {
          answerPayload = {
            correct_option_id: normalizedKeys[0],
            correct_option_ids: normalizedKeys,
          }
        } else {
          answerPayload = { correct_option_id: normalizedKeys[0] }
        }
      }
    }

    const rawPalace = Number(obj.palace_id)
    const rawPalaceId = Number.isInteger(rawPalace) && rawPalace > 0 ? rawPalace : null
    const rawDerived = Number(obj.src ?? obj.derived_from_question_id)
    const derivedFromQuestionId = Number.isInteger(rawDerived) && rawDerived !== 0 ? rawDerived : null
    const targetNodeId = String(obj.target_node_id ?? '').trim()
    const rawUnitHint = String(obj.u ?? obj.unit ?? obj.unit_id ?? '').trim()
    const rawCovered = obj.cov ?? obj.covered_nodes
    const coveredNodes = Array.isArray(rawCovered)
      ? rawCovered.map((entry) => String(entry ?? '').trim()).filter(Boolean)
      : undefined

    const { palaceId, unitId, cardId, resolvedNodeId, rootSourceId } = resolveUnitAndPalace({
      rawPalaceId,
      rawUnitHint: rawUnitHint || undefined,
      targetNodeId,
      derivedFromQuestionId,
      cards: context.cards,
      knownUnits: context.knownUnits,
      allowedUnitIds: context.allowedUnitIds,
      bindingData: context.bindingData,
      mainQuestions: context.mainQuestions,
      fallbackPalaceId: context.fallbackPalaceId,
      fallbackUnitId: context.fallbackUnitId,
    })

    const rawTier = String(obj.tier ?? obj.remediation_tier ?? (context.isPreview ? 'L1_anchor' : 'L2_discriminate')).trim() || 'L2_discriminate'
    const tier = TIER_ALIAS[rawTier.toUpperCase()] ?? rawTier
    const trapNote = String(obj.trap ?? obj.trap_note ?? '').trim()
    const analysis = String(obj.exp ?? obj.explanation ?? obj.analysis ?? '').trim()
    const round = Number.isInteger(Number(obj.remediation_round)) && Number(obj.remediation_round) > 0
      ? Number(obj.remediation_round)
      : context.roundNumber

    const tempId = allocId()
    items.push({
      id: tempId,
      palace_id: palaceId || null,
      sort_order: idx + 1,
      correct_count: 0,
      incorrect_count: 0,
      attempt_count: 0,
      question_type: questionType,
      stem,
      options,
      answer_payload: answerPayload,
      analysis,
      source_meta: {
        source_kind: EXTERNAL_AI_REMEDIATION_SOURCE_KIND,
        page_numbers: null,
        image_names: null,
        extra_prompt: '',
        ai_call_log_id: null,
        generated_at: nowIso,
        generation_mode: context.isPreview ? 'external_ai_preview_import' : 'external_ai_clipboard_import',
        remediation_tier: tier,
        remediation_round: round,
        derived_from_question_id: derivedFromQuestionId,
        trap_note: trapNote || null,
        prompt_strategy: context.promptStrategy,
      },
      created_at: nowIso,
      updated_at: nowIso,
      remediationMeta: {
        round,
        tier,
        derivedFromQuestionId,
        rootSourceId,
        targetNodeId: resolvedNodeId,
        unitId,
        cardId,
        palaceId,
        trapNote,
        promptStrategy: context.promptStrategy,
        savedQuestionId: null,
        coveredNodes,
        isPreview: context.isPreview,
      },
    })
  })

  return {
    items,
    diagnoses,
    errors,
    rawArrayCount: rawQuestionList.length,
    envelopeDetected,
  }
}

export function toCollectableDraft(item: RemediationQuestionItem): PalaceQuizQuestionDraft {
  const persistedDerivedId =
    item.remediationMeta.rootSourceId && item.remediationMeta.rootSourceId > 0
      ? item.remediationMeta.rootSourceId
      : item.remediationMeta.derivedFromQuestionId && item.remediationMeta.derivedFromQuestionId > 0
        ? item.remediationMeta.derivedFromQuestionId
        : null
  return {
    question_type: item.question_type,
    stem: item.stem,
    options: item.options,
    answer_payload: item.answer_payload,
    analysis: item.analysis,
    source_meta: {
      ...item.source_meta,
      source_kind: EXTERNAL_AI_REMEDIATION_SOURCE_KIND,
      derived_from_question_id: persistedDerivedId,
    },
  }
}
