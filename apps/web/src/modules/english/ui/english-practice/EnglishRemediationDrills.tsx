import { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { QuizQuestionInteraction, type QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestionDraft, PalaceQuizSourceMeta } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import {
  splitDrillSentences,
  tokenizeSpanDrillText,
} from '../../domain/english-practice/textTokenizer'
import type { EnglishRemediationDrill } from '../../domain/english-practice/types'

const EMPTY_SOURCE_META: PalaceQuizSourceMeta = {
  source_kind: 'english_remediation',
  page_numbers: null,
  image_names: null,
  extra_prompt: '',
  ai_call_log_id: null,
  generated_at: '',
  generation_mode: 'english_remediation',
}

/**
 * Adapt an English remediation drill into the shared PalaceQuizQuestionDraft
 * contract so all 5 Jelly interactive types + single-choice reuse the exact
 * same QuizQuestionInteraction component, animations, haptics, and audio cues.
 */
function adaptDrillToQuizQuestion(drill: EnglishRemediationDrill): PalaceQuizQuestionDraft {
  const payload = drill.payload || {}
  const base = {
    stem: drill.prompt || drill.title,
    options: [] as Array<{ id: string; text: string }>,
    analysis: drill.explanation || '',
    source_meta: EMPTY_SOURCE_META,
  }

  if (drill.type === 'matching') {
    const rawPairs = Array.isArray(payload.pairs) ? payload.pairs : []
    const pairs = rawPairs.map((raw, i) => {
      if (Array.isArray(raw)) {
        return {
          left_id: `l-${i}`,
          left: String(raw[0] ?? ''),
          right_id: `r-${i}`,
          right: String(raw[1] ?? ''),
        }
      }
      const obj = (raw ?? {}) as Record<string, unknown>
      const id = String(obj.id || i)
      return {
        left_id: String(obj.left_id || `l-${id}`),
        left: String(obj.left ?? ''),
        right_id: String(obj.right_id || `r-${id}`),
        right: String(obj.right ?? ''),
      }
    })
    return {
      ...base,
      question_type: 'matching',
      answer_payload: { pairs },
    }
  }

  if (drill.type === 'categorization') {
    const rawCats = Array.isArray(payload.categories) ? payload.categories : []
    const categories = rawCats.map((raw, i) => {
      const obj = (raw ?? {}) as Record<string, unknown>
      return {
        id: String(obj.id || `cat-${i}`),
        name: String(obj.name || obj.label || `分类 ${i + 1}`),
      }
    })
    const rawItems = Array.isArray(payload.items) ? payload.items : []
    const items = rawItems.map((raw, i) => {
      const obj = (raw ?? {}) as Record<string, unknown>
      return {
        id: String(obj.id || `it-${i}`),
        text: String(obj.text ?? ''),
        category_id: String(obj.category_id || obj.categoryId || categories[0]?.id || ''),
      }
    })
    return {
      ...base,
      question_type: 'categorization',
      answer_payload: { categories, items },
    }
  }

  if (drill.type === 'ordering') {
    const rawItems = Array.isArray(payload.items) ? payload.items : []
    const items = rawItems.map((raw, i) => {
      const obj = (raw ?? {}) as Record<string, unknown>
      return {
        id: String(obj.id || `ord-${i}`),
        text: String(obj.text ?? ''),
      }
    })
    const rawOrder = payload.correct_order_ids ?? payload.correctOrder
    const correct_order_ids = Array.isArray(rawOrder)
      ? rawOrder.map((id) => String(id))
      : items.map((it) => it.id)
    return {
      ...base,
      question_type: 'ordering',
      answer_payload: { items, correct_order_ids },
    }
  }

  if (drill.type === 'statement_set') {
    const rawStmts = Array.isArray(payload.statements) ? payload.statements : []
    const statements = rawStmts.map((raw, i) => {
      if (Array.isArray(raw)) {
        return {
          id: `st-${i}`,
          text: String(raw[0] ?? ''),
          is_true: Boolean(raw[1]),
          correction: raw[2] ? String(raw[2]) : undefined,
        }
      }
      const obj = (raw ?? {}) as Record<string, unknown>
      return {
        id: String(obj.id || `st-${i}`),
        text: String(obj.text ?? ''),
        is_true: Boolean(obj.is_true ?? obj.isTrue),
        correction: obj.correction
          ? String(obj.correction)
          : obj.explanation
            ? String(obj.explanation)
            : undefined,
      }
    })
    return {
      ...base,
      question_type: 'statement_set',
      answer_payload: { statements },
    }
  }

  if (drill.type === 'cloze_choice') {
    if (typeof payload.template === 'string' && payload.template.includes('{{')) {
      const word_bank = Array.isArray(payload.word_bank)
        ? payload.word_bank.map((w) => String(w))
        : Array.isArray(payload.choices)
          ? payload.choices.map((w) => String(w))
          : []
      return {
        ...base,
        question_type: 'cloze_choice',
        answer_payload: { template: payload.template, word_bank },
      }
    }
    const segments = Array.isArray(payload.segments) ? payload.segments.map((s) => String(s)) : []
    const answers = Array.isArray(payload.answers) ? payload.answers.map((a) => String(a)) : []
    const choices = Array.isArray(payload.choices) ? payload.choices.map((c) => String(c)) : []
    let template = ''
    for (let i = 0; i < segments.length; i += 1) {
      template += segments[i]
      if (i < answers.length) {
        template += `{{${answers[i]}}}`
      }
    }
    const word_bank = [...new Set([...answers, ...choices])]
    return {
      ...base,
      question_type: 'cloze_choice',
      answer_payload: { template, word_bank },
    }
  }

  // Default: single_choice -> multiple_choice
  const rawOptions = Array.isArray(payload.options) ? payload.options : []
  const options = rawOptions.map((raw, i) => {
    const obj = (raw ?? {}) as Record<string, unknown>
    return {
      id: String(obj.id || String.fromCharCode(65 + i)).toUpperCase(),
      text: String(obj.text ?? ''),
    }
  })
  const correct_option_id = String(payload.correct_option_id || payload.answer || 'A').toUpperCase()
  return {
    ...base,
    question_type: 'multiple_choice',
    options,
    answer_payload: { correct_option_id },
  }
}

export function EnglishDrillBody({
  drill,
  recordedResult,
  onResolve,
}: {
  drill: EnglishRemediationDrill
  recordedResult: boolean | undefined
  onResolve: (isCorrect: boolean) => void
}) {
  if (drill.type === 'span_select') {
    return <SpanSelectDrill drill={drill} recordedResult={recordedResult} onResolve={onResolve} />
  }
  return <SharedJellyDrill drill={drill} recordedResult={recordedResult} onResolve={onResolve} />
}

/** Reuses the main quiz flow's QuizQuestionInteraction for all 5 Jelly types + single choice. */
function SharedJellyDrill({
  drill,
  recordedResult,
  onResolve,
}: {
  drill: EnglishRemediationDrill
  recordedResult: boolean | undefined
  onResolve: (isCorrect: boolean) => void
}) {
  const question = useMemo(() => adaptDrillToQuizQuestion(drill), [drill])
  const [state, setState] = useState<QuizRuntimeState>(() =>
    recordedResult !== undefined ? { resolved: true, correct: recordedResult } : {},
  )

  return (
    <div className="flex flex-col gap-3">
      <QuizQuestionInteraction
        question={question}
        state={state}
        compact
        captureShortcuts={false}
        hideModeToggle
        minimalFeedback
        onStateChange={(updater) => {
          setState((prev) => {
            const next = updater(prev)
            if (next.resolved && !prev.resolved && typeof next.correct === 'boolean') {
              onResolve(next.correct)
            }
            return next
          })
        }}
        onChoiceResolve={(optionId, isCorrect) => {
          setState((prev) => ({
            ...prev,
            ...(Array.isArray(optionId) ? { selectedOptionIds: optionId } : { selectedOptionId: optionId }),
            resolved: true,
            correct: isCorrect,
          }))
          onResolve(isCorrect)
        }}
      />
      {state.resolved ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setState({})}
            className="gap-1"
          >
            <RotateCcw className="size-3.5" />
            重练此题
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** English-native interactive drill: tap main-clause words or evidence sentence directly in text. */
function SpanSelectDrill({
  drill,
  recordedResult,
  onResolve,
}: {
  drill: EnglishRemediationDrill
  recordedResult: boolean | undefined
  onResolve: (isCorrect: boolean) => void
}) {
  const mode = String(drill.payload.mode || 'tokens') === 'sentences' ? 'sentences' : 'tokens'
  const text = String(drill.payload.text || drill.passage || '')
  const correctIndices = useMemo(() => {
    const raw = drill.payload.correctIndices
    return new Set(Array.isArray(raw) ? raw.map((n) => Number(n)) : [])
  }, [drill.payload.correctIndices])

  const [picked, setPicked] = useState<Set<number>>(() => new Set())
  const [submitted, setSubmitted] = useState(recordedResult !== undefined)

  const tokens = useMemo(() => tokenizeSpanDrillText(text), [text])
  const sentences = useMemo(() => splitDrillSentences(text), [text])

  function toggleIdx(idx: number) {
    if (submitted) return
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }

  function submit() {
    if (submitted || picked.size === 0) return
    setSubmitted(true)
    const exactMatch =
      picked.size === correctIndices.size &&
      Array.from(correctIndices).every((idx) => picked.has(idx))
    onResolve(exactMatch)
  }

  return (
    <div className="flex flex-col gap-3" data-testid="drill-span-select">
      {mode === 'sentences' ? (
        <div className="flex flex-col gap-2">
          {sentences.map((sentence, idx) => {
            const isPicked = picked.has(idx)
            const isTarget = correctIndices.has(idx)
            return (
              <button
                key={idx}
                type="button"
                onClick={() => toggleIdx(idx)}
                className={cn(
                  'rounded-xl border p-3 text-left text-[0.98rem] leading-7 transition-colors',
                  submitted
                    ? isTarget && isPicked
                      ? 'border-success bg-success-soft text-success-strong'
                      : isTarget && !isPicked
                        ? 'border-dashed border-success bg-success-soft/40 text-foreground'
                        : !isTarget && isPicked
                          ? 'border-destructive bg-danger-soft text-danger-strong'
                          : 'border-border bg-background text-muted-foreground'
                    : isPicked
                      ? 'border-ai-accent bg-ai-accent-soft text-foreground'
                      : 'border-border bg-background text-foreground hover:border-ai-border',
                )}
              >
                {sentence}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-background p-4 text-[1.05rem] leading-9">
          {tokens.map((tok, i) => {
            if (tok.kind === 'gap' || tok.wordIndex === undefined) {
              return <span key={i}>{tok.text}</span>
            }
            const idx = tok.wordIndex
            const isPicked = picked.has(idx)
            const isTarget = correctIndices.has(idx)
            return (
              <button
                key={i}
                type="button"
                data-testid={`span-token-${idx}`}
                onClick={() => toggleIdx(idx)}
                className={cn(
                  'mx-0.5 inline rounded-md border px-1.5 py-0.5 transition-colors',
                  submitted
                    ? isTarget && isPicked
                      ? 'border-success bg-success-soft font-semibold text-success-strong'
                      : isTarget && !isPicked
                        ? 'border-dashed border-success bg-success-soft/45 font-semibold text-success-strong'
                        : !isTarget && isPicked
                          ? 'border-destructive bg-danger-soft text-danger-strong line-through'
                          : 'border-transparent text-muted-foreground'
                    : isPicked
                      ? 'border-ai-accent bg-ai-accent-soft font-medium text-ai-accent'
                      : 'border-transparent hover:bg-muted',
                )}
              >
                {tok.text}
              </button>
            )
          })}
        </div>
      )}

      <div className="flex items-center gap-2">
        {!submitted ? (
          <Button size="sm" disabled={picked.size === 0} onClick={submit}>
            确认点选（已选 {picked.size}）
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPicked(new Set())
              setSubmitted(false)
            }}
            className="gap-1"
          >
            <RotateCcw className="size-3.5" />
            重练此题
          </Button>
        )}
      </div>
    </div>
  )
}
