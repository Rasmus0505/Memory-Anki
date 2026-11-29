import type {
  FreestyleBoundQuizPlacement,
  FreestyleFeedConfig,
  FreestyleLearnScope,
  FreestyleReviewNewRatio,
  FreestyleMixMode,
  FreestyleMixRatio,
  FreestylePalaceOrder,
  FreestylePalaceStreamConfig,
  FreestyleQuestionTypeFilter,
  FreestyleQuizMasteryBucket,
  FreestyleQuizOrder,
  FreestyleOverlayQuestionRange,
  FreestyleQuizScope,
  FreestyleStreamScope,
  FreestyleSubjectScope,
  FreestyleTrainingMode,
  FreestyleTrainingMix,
  FreestyleTrainingStream,
  FreestyleTrainingStreams,
  FreestyleUnitOrder,
} from '@/shared/api/contracts'
import {
  asOverlayQuestionKinds,
  asOverlayRatingInherit,
  asOverlayTypeOrder,
  asOverlayTypePalaceNesting,
  DEFAULT_OVERLAY_QUESTION_KINDS,
} from './overlayQuizConfig'

export const FREESTYLE_FEED_CONFIG_STORAGE_KEY = 'memory-anki.freestyle.feed-config.v2'
export const LEGACY_FREESTYLE_FEED_CONFIG_STORAGE_KEY = 'memory-anki.freestyle.feed-config.v1'

export const FREESTYLE_TRAINING_MODES: FreestyleTrainingMode[] = [
  'memory_palace',
  'quiz',
  'english',
  'mixed',
]

export const FREESTYLE_UI_TRAINING_MODES: Array<Exclude<FreestyleTrainingMode, 'english'>> = [
  'memory_palace',
  'quiz',
  'mixed',
]

export const FREESTYLE_TRAINING_STREAMS: FreestyleTrainingStream[] = [
  'memory_palace',
  'quiz',
  'english',
]

export const FREESTYLE_UI_TRAINING_STREAMS: Array<'memory_palace' | 'quiz'> = [
  'memory_palace',
  'quiz',
]

export const FREESTYLE_MIX_MODES: FreestyleMixMode[] = [
  'mindmap_only',
  'quiz_only',
  'sequential_map_quiz',
  'sequential_quiz_map',
  'ratio',
  'random',
]

export const FREESTYLE_BOUND_QUIZ_PLACEMENTS: FreestyleBoundQuizPlacement[] = [
  'follow_unit',
  'into_mix',
  'quiz_stream',
]

export const FREESTYLE_QUIZ_MASTERY_BUCKETS: FreestyleQuizMasteryBucket[] = [
  'unseen',
  'weak',
  'reinforce',
  'stable',
]

export const FREESTYLE_QUIZ_SCOPES: FreestyleQuizScope[] = [
  'cross_palace_random',
  'single_palace_random',
]

export const FREESTYLE_OVERLAY_QUESTION_RANGES: FreestyleOverlayQuestionRange[] = [
  'round_units',
  'whole_palace',
]

/** Default: new + weak + reinforce (exclude already-stable). */
export const DEFAULT_QUIZ_MASTERY_BUCKETS: FreestyleQuizMasteryBucket[] = [
  'unseen',
  'weak',
  'reinforce',
]

/** Both pools. The UI keeps at least one selected. */
export const DEFAULT_FREESTYLE_LEARN_SCOPE: FreestyleLearnScope[] = ['new', 'review']

export const DEFAULT_FREESTYLE_FEED_CONFIG: FreestyleFeedConfig = {
  training_mode: 'mixed',
  mixed_modes: ['memory_palace', 'quiz'],
  learn_scope: [...DEFAULT_FREESTYLE_LEARN_SCOPE],
  streams: {
    memory_palace: {
      specific_palace_ids: [],
      extra_palace_ids: [],
      subject_scope: 'all',
      subject_ids: [],
      palace_order: 'finish_palace_then_next',
      unit_order: 'structured',
    },
    quiz: {
      specific_palace_ids: [],
      extra_palace_ids: [],
      subject_scope: 'all',
      subject_ids: [],
      question_type: 'all',
      mastery_buckets: [...DEFAULT_QUIZ_MASTERY_BUCKETS],
      quiz_scope: 'cross_palace_random',
      overlay_question_range: 'round_units',
      weak_priority: true,
      order: 'new_first',
    },
    english: {
      specific_palace_ids: [],
      extra_palace_ids: [],
      subject_scope: 'english',
      subject_ids: [],
      palace_order: 'finish_palace_then_next',
      unit_order: 'structured',
    },
  },
  mix: {
    strategy: 'ratio',
    ratios: { memory_palace: 2, quiz: 1, english: 1 },
  },
  seed: 17,
  new_placement: 'new_first',
  review_new_ratio: 4,
  content: {
    mindmap_branch: true,
    anki_card: false,
    quiz_question: true,
  },
  weights: {
    mindmap_branch: 2,
    anki_card: 0,
    quiz_question: 1,
  },
  mix_mode: 'ratio',
  mix_ratio: {
    mindmap: 2,
    quiz: 1,
  },
  bound_quiz_placement: 'into_mix',
  palace_order: 'finish_palace_then_next',
  quiz_mastery_buckets: [...DEFAULT_QUIZ_MASTERY_BUCKETS],
  quiz_scope: 'cross_palace_random',
  specific_palace_ids: [],
  subject_scope: 'all',
  subject_ids: [],
  question_type: 'all',
  weak_quiz_priority: true,
  overlay_quiz_setup_done: false,
  overlay_question_range: 'round_units',
  overlay_question_kinds: [...DEFAULT_OVERLAY_QUESTION_KINDS],
  overlay_type_order: 'interleave',
  overlay_type_palace_nesting: 'palace_then_type',
  overlay_rating_inherit: 'lowest_reviewed',
  overlay_include_ai_questions: false,
}

function asBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback
}

function asInt(value: unknown, fallback: number, min: number, max: number) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.round(number)))
}

function asIdList(value: unknown) {
  if (!Array.isArray(value)) return []
  const seen = new Set<number>()
  const result: number[] = []
  value.forEach((item) => {
    const id = Number(item)
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) return
    seen.add(id)
    result.push(id)
  })
  return result
}

function asPalaceOrder(value: unknown): FreestylePalaceOrder {
  if (value === 'interleave_palaces' || value === 'exam_priority') return value
  return 'finish_palace_then_next'
}

function asQuestionType(value: unknown): FreestyleQuestionTypeFilter {
  const allowed: FreestyleQuestionTypeFilter[] = [
    'all',
    'multiple_choice',
    'true_false',
    'fill_blank',
    'matching',
    'ordering',
    'categorization',
    'statement_set',
    'cloze_choice',
    'short_answer',
  ]
  return allowed.includes(value as FreestyleQuestionTypeFilter)
    ? (value as FreestyleQuestionTypeFilter)
    : 'all'
}

function asMixMode(value: unknown): FreestyleMixMode | null {
  return FREESTYLE_MIX_MODES.includes(value as FreestyleMixMode)
    ? (value as FreestyleMixMode)
    : null
}

const FREESTYLE_REVIEW_NEW_RATIOS: readonly FreestyleReviewNewRatio[] = [1, 2, 4]

function asReviewNewRatio(value: unknown): FreestyleReviewNewRatio {
  const number = Number(value)
  return FREESTYLE_REVIEW_NEW_RATIOS.includes(number as FreestyleReviewNewRatio)
    ? (number as FreestyleReviewNewRatio)
    : DEFAULT_FREESTYLE_FEED_CONFIG.review_new_ratio
}

/** 新学 / 复习 pool. Empty or unknown falls back to both. */
function asLearnScope(value: unknown): FreestyleLearnScope[] {
  if (Array.isArray(value)) {
    const chosen = new Set(value.map((item) => String(item)))
    const result = (['new', 'review'] as const).filter((scope) => chosen.has(scope))
    if (result.length) return [...result]
  }
  return [...DEFAULT_FREESTYLE_LEARN_SCOPE]
}

function asBoundPlacement(value: unknown): FreestyleBoundQuizPlacement {
  // Missing -> new default into_mix (bound quizzes count toward mix_ratio).
  if (value === undefined || value === null || value === '') {
    return DEFAULT_FREESTYLE_FEED_CONFIG.bound_quiz_placement
  }
  return FREESTYLE_BOUND_QUIZ_PLACEMENTS.includes(value as FreestyleBoundQuizPlacement)
    ? (value as FreestyleBoundQuizPlacement)
    : DEFAULT_FREESTYLE_FEED_CONFIG.bound_quiz_placement
}

function asQuizOrder(value: unknown): FreestyleQuizOrder {
  return value === 'random' ? 'random' : 'new_first'
}

function asQuizScope(value: unknown): FreestyleQuizScope {
  return value === 'single_palace_random' ? 'single_palace_random' : 'cross_palace_random'
}

function asOverlayQuestionRange(value: unknown): FreestyleOverlayQuestionRange {
  // Old stored values ('all', 'due') and anything unknown fall to the new
  // default: the round's own review units.
  return value === 'whole_palace' ? 'whole_palace' : 'round_units'
}

function asSubjectScope(value: unknown): FreestyleSubjectScope {
  return value === 'english' || value === 'non_english' ? value : 'all'
}

function asTrainingMode(value: unknown): FreestyleTrainingMode | null {
  return FREESTYLE_TRAINING_MODES.includes(value as FreestyleTrainingMode)
    ? value as FreestyleTrainingMode
    : null
}

function asUnitOrder(value: unknown): FreestyleUnitOrder {
  return value === 'random' ? 'random' : 'structured'
}

function asMixStrategy(value: unknown): FreestyleTrainingMix['strategy'] {
  return value === 'random' || value === 'sequential' ? value : 'ratio'
}

function streamScope(
  value: unknown,
  fallback: FreestyleStreamScope,
): FreestyleStreamScope {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const subjectIds = asIdList(raw.subject_ids ?? fallback.subject_ids)
  return {
    specific_palace_ids: asIdList(raw.specific_palace_ids ?? fallback.specific_palace_ids),
    extra_palace_ids: asIdList(raw.extra_palace_ids ?? fallback.extra_palace_ids ?? []),
    subject_scope: subjectIds.length ? 'all' : asSubjectScope(raw.subject_scope ?? fallback.subject_scope),
    subject_ids: subjectIds,
  }
}

/**
 * Add one palace to the round's scope without replacing the selection.
 *
 * The palace stream drives the cards; the quiz stream follows the same palace
 * set so bound questions for the new unit are fetched. English keeps its own
 * scope and is deliberately untouched.
 */
export function addExtraPalace(
  config: FreestyleFeedConfig,
  palaceId: number,
): FreestyleFeedConfig {
  if (!Number.isInteger(palaceId) || palaceId <= 0) return config
  const merge = <T extends FreestyleStreamScope>(stream: T): T => ({
    ...stream,
    extra_palace_ids: [...new Set([...(stream.extra_palace_ids ?? []), palaceId])].sort((a, b) => a - b),
  })
  return {
    ...config,
    streams: {
      ...config.streams,
      memory_palace: merge(config.streams.memory_palace),
      quiz: merge(config.streams.quiz),
    },
  }
}

/**
 * Drop every directory-added palace. The learner asked for the stored selection
 * to be the whole scope again, so both palace streams must go back together —
 * clearing only memory would keep the quiz stream pulling the old palace.
 */
export function clearExtraPalaces(config: FreestyleFeedConfig): FreestyleFeedConfig {
  const clear = <T extends FreestyleStreamScope>(stream: T): T => ({
    ...stream,
    extra_palace_ids: [],
  })
  return {
    ...config,
    streams: {
      ...config.streams,
      memory_palace: clear(config.streams.memory_palace),
      quiz: clear(config.streams.quiz),
      english: clear(config.streams.english),
    },
  }
}

function migrateEnglishTraining(
  trainingMode: FreestyleTrainingMode,
  mixedModes: FreestyleTrainingStream[],
  memory: FreestylePalaceStreamConfig,
  english: FreestylePalaceStreamConfig,
): {
  trainingMode: FreestyleTrainingMode
  mixedModes: FreestyleTrainingStream[]
  memory: FreestylePalaceStreamConfig
} {
  const hadEnglish = trainingMode === 'english' || mixedModes.includes('english')
  if (!hadEnglish) return { trainingMode, mixedModes, memory }

  const hadMemory = trainingMode === 'memory_palace' || mixedModes.includes('memory_palace')
  const bothPalaceStreams = hadMemory && trainingMode !== 'english'
  let nextMemory = memory

  if (trainingMode === 'english' || !hadMemory) {
    nextMemory = {
      ...nextMemory,
      palace_order: english.palace_order,
      unit_order: english.unit_order,
      specific_palace_ids: nextMemory.specific_palace_ids.length
        ? nextMemory.specific_palace_ids
        : [...english.specific_palace_ids],
    }
  }

  if (bothPalaceStreams) {
    nextMemory = {
      ...nextMemory,
      subject_scope: 'all',
      subject_ids: [],
      specific_palace_ids: [...new Set([...nextMemory.specific_palace_ids, ...english.specific_palace_ids])],
    }
  } else {
    nextMemory = {
      ...nextMemory,
      subject_scope: 'english',
      subject_ids: nextMemory.subject_ids.length ? nextMemory.subject_ids : [...english.subject_ids],
      specific_palace_ids: nextMemory.specific_palace_ids.length
        ? nextMemory.specific_palace_ids
        : [...english.specific_palace_ids],
    }
  }

  let nextModes = mixedModes.filter((item) => item !== 'english')
  if (!nextModes.includes('memory_palace')) nextModes = ['memory_palace', ...nextModes]
  let nextMode = trainingMode
  if (nextMode === 'english') {
    nextMode = 'memory_palace'
    nextModes = ['memory_palace']
  } else if (nextMode === 'mixed' && nextModes.length < 2) {
    nextMode = nextModes[0] ?? 'memory_palace'
    nextModes = [nextMode]
  }
  return { trainingMode: nextMode, mixedModes: nextModes, memory: nextMemory }
}

function inferTrainingMode(
  rawMode: unknown,
  rawMixMode: unknown,
  content: { mindmap_branch: boolean; quiz_question: boolean },
  subjectScope: FreestyleSubjectScope,
): FreestyleTrainingMode {
  const explicit = asTrainingMode(rawMode)
  if (explicit) return explicit
  const legacyMixMode = asMixMode(rawMixMode)
  if (legacyMixMode === 'quiz_only') return 'quiz'
  if (legacyMixMode === 'mindmap_only') {
    return subjectScope === 'english' ? 'english' : 'memory_palace'
  }
  if (content.mindmap_branch && !content.quiz_question) {
    return subjectScope === 'english' ? 'english' : 'memory_palace'
  }
  if (!content.mindmap_branch && content.quiz_question) return 'quiz'
  return 'mixed'
}

function sanitizeMixedModes(value: unknown, fallback: FreestyleTrainingStream[]): FreestyleTrainingStream[] {
  const raw = Array.isArray(value) ? value : []
  const next = [...new Set(raw.filter((item): item is FreestyleTrainingStream =>
    FREESTYLE_TRAINING_STREAMS.includes(item as FreestyleTrainingStream),
  ))]
  if (next.length > 0) return next
  return [...fallback]
}

/**
 * Multi-select mastery buckets. Empty / invalid -> default.
 * Legacy: when field missing, map due_policy expand modes to include stable.
 */
function asQuizMasteryBuckets(value: unknown): FreestyleQuizMasteryBucket[] {
  if (Array.isArray(value)) {
    const seen = new Set<FreestyleQuizMasteryBucket>()
    const result: FreestyleQuizMasteryBucket[] = []
    value.forEach((item) => {
      if (!FREESTYLE_QUIZ_MASTERY_BUCKETS.includes(item as FreestyleQuizMasteryBucket)) return
      const scope = item as FreestyleQuizMasteryBucket
      if (seen.has(scope)) return
      seen.add(scope)
      result.push(scope)
    })
    if (result.length > 0) return result
  }
  return [...DEFAULT_QUIZ_MASTERY_BUCKETS]
}

function asMixRatio(
  value: unknown,
  weights: { mindmap_branch: number; anki_card: number; quiz_question: number },
  options?: { hasExplicitWeights?: boolean },
): FreestyleMixRatio {
  const hasExplicitWeights = Boolean(options?.hasExplicitWeights)
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  if (raw) {
    return {
      mindmap: asInt(raw.mindmap, DEFAULT_FREESTYLE_FEED_CONFIG.mix_ratio.mindmap, 1, 10),
      quiz: asInt(raw.quiz, DEFAULT_FREESTYLE_FEED_CONFIG.mix_ratio.quiz, 1, 10),
    }
  }
  if (hasExplicitWeights) {
    // Legacy: derive from weights (palace-side = mindmap + anki).
    const mapWeight = Math.max(0, weights.mindmap_branch) + Math.max(0, weights.anki_card)
    const quizWeight = Math.max(0, weights.quiz_question)
    return {
      mindmap: Math.min(10, Math.max(1, mapWeight || 2)),
      quiz: Math.min(10, Math.max(1, quizWeight || 1)),
    }
  }
  return { ...DEFAULT_FREESTYLE_FEED_CONFIG.mix_ratio }
}

/**
 * Infer mix_mode from legacy content/weights when the field is missing.
 * Keeps older USB preferences behaving like the previous weight interleave.
 */
function inferMixMode(
  rawMode: unknown,
  content: { mindmap_branch: boolean; anki_card: boolean; quiz_question: boolean },
): FreestyleMixMode {
  const explicit = asMixMode(rawMode)
  if (explicit) return explicit

  const mapOn = content.mindmap_branch || content.anki_card
  const quizOn = content.quiz_question
  if (mapOn && !quizOn) return 'mindmap_only'
  if (!mapOn && quizOn) return 'quiz_only'
  // Previous default was weighted interleave of map + quiz.
  return 'ratio'
}

/** Queue-construction knobs. Changing these reorders unstarted round-plan cards. */
export function queueConstructionSignature(value: unknown): string {
  const config = sanitizeFreestyleFeedConfig(value)
  return JSON.stringify({
    training_mode: config.training_mode,
    mixed_modes: config.mixed_modes,
    mix: config.mix,
    seed: config.seed,
    learn_scope: config.learn_scope,
    palace_order: config.streams.memory_palace.palace_order,
    unit_order: config.streams.memory_palace.unit_order,
    quiz_scope: config.streams.quiz.quiz_scope,
    weak_priority: config.streams.quiz.weak_priority,
    question_type: config.streams.quiz.question_type,
    quiz_order: config.streams.quiz.order,
  })
}

export function sanitizeFreestyleFeedConfig(value: unknown): FreestyleFeedConfig {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const contentRaw = raw.content && typeof raw.content === 'object' ? (raw.content as Record<string, unknown>) : {}
  const weightsRaw = raw.weights && typeof raw.weights === 'object' ? (raw.weights as Record<string, unknown>) : {}
  const legacySubjectScope = asSubjectScope(raw.subject_scope)
  const legacyMindmap = asBoolean(contentRaw.mindmap_branch, true)
  const legacyQuiz = asBoolean(contentRaw.quiz_question, true)
  const legacyMode = inferTrainingMode(raw.training_mode, raw.mix_mode, {
    mindmap_branch: legacyMindmap,
    quiz_question: legacyQuiz,
  }, legacySubjectScope)
  const weights = {
    mindmap_branch: asInt(weightsRaw.mindmap_branch, 2, 0, 20),
    anki_card: 0,
    quiz_question: asInt(weightsRaw.quiz_question, 1, 0, 20),
  }
  const legacyMixMode = inferMixMode(raw.mix_mode, {
    mindmap_branch: legacyMindmap,
    anki_card: false,
    quiz_question: legacyQuiz,
  })
  const legacyMixRatio = asMixRatio(raw.mix_ratio, weights, {
    hasExplicitWeights: Object.prototype.hasOwnProperty.call(raw, 'weights'),
  })
  const legacyIds = asIdList(raw.specific_palace_ids)
  const legacyPalaceOrder = asPalaceOrder(raw.palace_order)
  const rawStreams = raw.streams && typeof raw.streams === 'object'
    ? raw.streams as Record<string, unknown>
    : {}
  const hasExplicitNewConfig = Object.prototype.hasOwnProperty.call(raw, 'training_mode')
    || Object.prototype.hasOwnProperty.call(raw, 'streams')
    || Object.keys(raw).length === 0
  const rawMemory = rawStreams.memory_palace && typeof rawStreams.memory_palace === 'object'
    ? rawStreams.memory_palace as Record<string, unknown>
    : {}
  const rawQuiz = rawStreams.quiz && typeof rawStreams.quiz === 'object'
    ? rawStreams.quiz as Record<string, unknown>
    : {}
  const rawEnglish = rawStreams.english && typeof rawStreams.english === 'object'
    ? rawStreams.english as Record<string, unknown>
    : {}
  const memoryFallbackScope: FreestyleSubjectScope = Object.keys(raw).length === 0
    ? 'all'
    : hasExplicitNewConfig
      ? 'all'
      : legacySubjectScope === 'english'
        ? 'non_english'
        : legacySubjectScope

  const memoryScope = streamScope(rawMemory, {
    specific_palace_ids: legacySubjectScope === 'english' ? [] : legacyIds,
    subject_scope: memoryFallbackScope,
    subject_ids: [],
  })
  const quizScope = streamScope(rawQuiz, {
    specific_palace_ids: legacyIds,
    subject_scope: legacySubjectScope,
    subject_ids: [],
  })
  const englishScope = streamScope(rawEnglish, {
    specific_palace_ids: legacySubjectScope === 'english' ? legacyIds : [],
    subject_scope: 'english',
    subject_ids: [],
  })
  englishScope.subject_scope = 'english'

  let memoryStream = {
    ...memoryScope,
    palace_order: asPalaceOrder(rawMemory.palace_order ?? legacyPalaceOrder),
    unit_order: asUnitOrder(rawMemory.unit_order),
  }
  const englishStream = {
    ...englishScope,
    palace_order: asPalaceOrder(rawEnglish.palace_order ?? legacyPalaceOrder),
    unit_order: asUnitOrder(rawEnglish.unit_order),
  }
  const quizStream = {
    ...quizScope,
    question_type: asQuestionType(rawQuiz.question_type ?? raw.question_type),
    mastery_buckets: asQuizMasteryBuckets(
      rawQuiz.mastery_buckets ?? raw.quiz_mastery_buckets,
    ),
    quiz_scope: asQuizScope(rawQuiz.quiz_scope ?? raw.quiz_scope),
    overlay_question_range: asOverlayQuestionRange(
      rawQuiz.overlay_question_range ?? raw.overlay_question_range,
    ),
    weak_priority: asBoolean(rawQuiz.weak_priority ?? raw.weak_quiz_priority, true),
    order: asQuizOrder(rawQuiz.order),
  }

  const hasExplicitNewMode = Object.prototype.hasOwnProperty.call(raw, 'training_mode')
  let trainingMode = hasExplicitNewMode ? (asTrainingMode(raw.training_mode) ?? legacyMode) : legacyMode
  const modeFallback: FreestyleTrainingStream[] = legacyMode === 'mixed'
    ? [legacyMindmap ? 'memory_palace' : 'quiz', ...(legacyMindmap && legacyQuiz ? ['quiz' as const] : [])]
    : [legacyMode === 'english' ? 'english' : legacyMode === 'quiz' ? 'quiz' : 'memory_palace']
  let mixedModes = sanitizeMixedModes(raw.mixed_modes, modeFallback.length >= 2 ? modeFallback : ['memory_palace', 'quiz'])
  if (trainingMode !== 'mixed') mixedModes = [trainingMode]
  if (trainingMode === 'mixed' && mixedModes.length < 2) {
    trainingMode = mixedModes[0] ?? 'memory_palace'
    mixedModes = [trainingMode]
  }
  const migrated = migrateEnglishTraining(trainingMode, mixedModes, memoryStream, englishStream)
  trainingMode = migrated.trainingMode
  mixedModes = migrated.mixedModes
  memoryStream = migrated.memory

  const rawMix = raw.mix && typeof raw.mix === 'object' ? raw.mix as Record<string, unknown> : {}
  const rawRatios = rawMix.ratios && typeof rawMix.ratios === 'object' ? rawMix.ratios as Record<string, unknown> : {}
  const legacyStrategy = legacyMixMode === 'random'
    ? 'random'
    : legacyMixMode === 'sequential_map_quiz' || legacyMixMode === 'sequential_quiz_map'
      ? 'sequential'
      : 'ratio'
  const mix: FreestyleTrainingMix = {
    strategy: asMixStrategy(rawMix.strategy ?? legacyStrategy),
    ratios: {
      memory_palace: asInt(rawRatios.memory_palace, legacyMixRatio.mindmap, 1, 10),
      quiz: asInt(rawRatios.quiz, legacyMixRatio.quiz, 1, 10),
      english: asInt(rawRatios.english, 1, 1, 10),
    },
  }

  const mapStreams = mixedModes.filter((item) => item === 'memory_palace' || item === 'english')
  const hasMemory = trainingMode === 'memory_palace' || (trainingMode === 'mixed' && mixedModes.includes('memory_palace'))
  const hasEnglish = trainingMode === 'english' || (trainingMode === 'mixed' && mixedModes.includes('english'))
  const hasQuiz = trainingMode === 'quiz' || (trainingMode === 'mixed' && mixedModes.includes('quiz'))
  const mapRatio = mapStreams.reduce((sum, item) => sum + mix.ratios[item], 0)
  const quizRatio = hasQuiz ? mix.ratios.quiz : 0
  const firstMap = mixedModes.find((item) => item === 'memory_palace' || item === 'english')
  const mixMode: FreestyleMixMode = trainingMode === 'quiz'
    ? 'quiz_only'
    : trainingMode === 'memory_palace' || trainingMode === 'english' || !hasQuiz
      ? 'mindmap_only'
      : mix.strategy === 'random'
        ? 'random'
        : mix.strategy === 'sequential'
          ? (firstMap ? 'sequential_map_quiz' : 'sequential_quiz_map')
          : 'ratio'
  const legacySpecificIds = [...new Set([
    ...(hasMemory ? memoryStream.specific_palace_ids : []),
    ...(hasEnglish ? englishStream.specific_palace_ids : []),
    ...(hasQuiz ? quizStream.specific_palace_ids : []),
  ])]
  const legacyScope = trainingMode === 'english'
    ? 'english'
    : trainingMode === 'memory_palace'
      ? memoryStream.subject_scope
      : trainingMode === 'quiz'
        ? quizStream.subject_scope
        : 'all'
  const legacyPalace = hasMemory ? memoryStream.palace_order : englishStream.palace_order
  const legacyQuestionType = quizStream.question_type
  const mixRatio: FreestyleMixRatio = {
    mindmap: Math.max(1, mapRatio || 2),
    quiz: Math.max(1, quizRatio || 1),
  }

  return {
    training_mode: trainingMode,
    mixed_modes: mixedModes,
    streams: {
      memory_palace: memoryStream,
      quiz: quizStream,
      english: englishStream,
    } as FreestyleTrainingStreams,
    mix,
    seed: asInt(raw.seed, 17, 1, 2_147_483_647),
    new_placement: DEFAULT_FREESTYLE_FEED_CONFIG.new_placement,
    review_new_ratio: asReviewNewRatio(raw.review_new_ratio),
    learn_scope: asLearnScope(raw.learn_scope),
    content: {
      mindmap_branch: hasMemory || hasEnglish,
      anki_card: false,
      quiz_question: hasQuiz,
    },
    weights: {
      mindmap_branch: hasMemory || hasEnglish ? Math.max(1, mapRatio || 2) : 0,
      anki_card: 0,
      quiz_question: hasQuiz ? Math.max(1, quizRatio || 1) : 0,
    },
    mix_mode: mixMode,
    mix_ratio: mixRatio,
    bound_quiz_placement: asBoundPlacement(raw.bound_quiz_placement),
    palace_order: legacyPalace,
    quiz_mastery_buckets: quizStream.mastery_buckets,
    quiz_scope: quizStream.quiz_scope,
    overlay_question_range: quizStream.overlay_question_range,
    specific_palace_ids: legacySpecificIds,
    subject_scope: legacyScope,
    subject_ids: trainingMode === 'quiz' ? quizStream.subject_ids : memoryStream.subject_ids,
    question_type: legacyQuestionType,
    weak_quiz_priority: quizStream.weak_priority,
    overlay_quiz_setup_done: asBoolean(raw.overlay_quiz_setup_done, false),
    overlay_question_kinds: asOverlayQuestionKinds(raw.overlay_question_kinds),
    overlay_type_order: asOverlayTypeOrder(raw.overlay_type_order),
    overlay_type_palace_nesting: asOverlayTypePalaceNesting(raw.overlay_type_palace_nesting),
    overlay_rating_inherit: asOverlayRatingInherit(raw.overlay_rating_inherit),
    overlay_include_ai_questions: asBoolean(raw.overlay_include_ai_questions, false),
  }
}

/** Palace/subject filter identity. A change rebinds the current round; it does not mint one. */
export function freestylePalaceScopeSignature(config: FreestyleFeedConfig): string {
  return JSON.stringify({
    memory_palace: {
      specific_palace_ids: [...config.streams.memory_palace.specific_palace_ids].sort((left, right) => left - right),
      subject_scope: config.streams.memory_palace.subject_scope,
      subject_ids: [...config.streams.memory_palace.subject_ids].sort((left, right) => left - right),
    },
    quiz: {
      specific_palace_ids: [...config.streams.quiz.specific_palace_ids].sort((left, right) => left - right),
      subject_scope: config.streams.quiz.subject_scope,
      subject_ids: [...config.streams.quiz.subject_ids].sort((left, right) => left - right),
    },
    english: {
      specific_palace_ids: [...config.streams.english.specific_palace_ids].sort((left, right) => left - right),
      subject_scope: config.streams.english.subject_scope,
      subject_ids: [...config.streams.english.subject_ids].sort((left, right) => left - right),
    },
  })
}

export function createOperationId(now = Date.now(), randomPart = Math.random().toString(36).slice(2, 10)) {
  return `freestyle-op-${now}-${randomPart}`
}
