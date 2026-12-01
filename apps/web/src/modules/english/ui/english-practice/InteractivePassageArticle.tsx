import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Check, Expand, Link2, Search, Trash2, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import {
  extractSpanText,
  parseParagraphSentences,
} from '../../domain/english-practice/textTokenizer'
import { isSpeechSupported, speakEnglishText, stopEnglishSpeech } from './englishSpeech'
import {
  SENTENCE_MARK_REASONS,
  WORD_MARK_REASONS,
  type EnglishPracticePassage,
  type EnglishTextMark,
} from '../../domain/english-practice/types'

interface InteractivePassageArticleProps {
  passage: EnglishPracticePassage
  activeQuestionIndex: number
  answers: Record<string, string>
  graded: boolean
  revealedQuestionIds: Set<string>
  textMarks: EnglishTextMark[]
  onSelectQuestionByBlankNumber: (blankNumber: number) => void
  onChangeTextMarks: (next: EnglishTextMark[]) => void
  onLookupWord: (word: string, event: MouseEvent<HTMLElement>) => void
}

export function InteractivePassageArticle({
  passage,
  activeQuestionIndex,
  answers,
  graded,
  revealedQuestionIds,
  textMarks,
  onSelectQuestionByBlankNumber,
  onChangeTextMarks,
  onLookupWord,
}: InteractivePassageArticleProps) {
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null)
  const [phraseStart, setPhraseStart] = useState<{
    markId: string
    paragraphIndex: number
    tokenIndex: number
  } | null>(null)
  const [speakingKey, setSpeakingKey] = useState<string | null>(null)
  const paragraphRefs = useRef<Array<HTMLDivElement | null>>([])
  const markIdSeqRef = useRef(0)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  const activeQuestion = passage.questions[activeQuestionIndex] ?? null
  const activeParagraphIndex = activeQuestion?.paragraphIndex ?? 0

  const parsedParagraphs = useMemo(
    () => passage.paragraphs.map((para) => parseParagraphSentences(para)),
    [passage.paragraphs],
  )

  const questionByBlankNum = useMemo(() => {
    const map = new Map<number, EnglishPracticePassage['questions'][number]>()
    for (const q of passage.questions) {
      map.set(q.number, q)
    }
    return map
  }, [passage.questions])

  // 换题时只滚文章自己：完形定位到当前空格，阅读定位到对应段落；已经看得见就不动。
  const articleSettled = useRef(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const body = bodyRef.current
      if (!body || typeof body.scrollTo !== 'function') return
      const behavior: ScrollBehavior = articleSettled.current ? 'smooth' : 'auto'
      articleSettled.current = true
      const blank = activeQuestion
      ? body.querySelector<HTMLElement>(`[data-testid="practice-cloze-blank-${activeQuestion.number}"]`)
      : null
      const target = blank ?? paragraphRefs.current[activeParagraphIndex]
      if (!target) return
      const view = body.getBoundingClientRect()
      const box = target.getBoundingClientRect()
      if (box.top >= view.top && box.bottom <= view.bottom) return
      const room = Math.max(0, view.height - box.height)
      body.scrollTo({ top: body.scrollTop + box.top - view.top - Math.min(room / 2, 96), behavior })
    }, articleSettled.current ? 0 : 80)
    return () => window.clearTimeout(timer)
  }, [activeParagraphIndex, activeQuestion])

  useEffect(() => {
    return () => stopEnglishSpeech()
  }, [])

  const activeMark = useMemo(
    () => textMarks.find((m) => m.id === activeMarkId) ?? null,
    [textMarks, activeMarkId],
  )

  const canRevealAssistance = graded || (activeQuestion ? revealedQuestionIds.has(activeQuestion.id) : false)

  const visibleMarks = useMemo(
    () => (canRevealAssistance ? textMarks : textMarks.filter((m) => !m.archivedFromPriorRun)),
    [canRevealAssistance, textMarks],
  )

  function findMarkForToken(paragraphIndex: number, tokenIndex: number): EnglishTextMark | undefined {
    return visibleMarks.find(
      (m) =>
        m.paragraphIndex === paragraphIndex &&
        tokenIndex >= m.startTokenIndex &&
        tokenIndex <= m.endTokenIndex,
    )
  }

  function handleWordTap(
    paragraphIndex: number,
    sentenceIndex: number,
    tokenIndex: number,
    wordText: string,
    event: MouseEvent<HTMLButtonElement>,
  ) {
    event.stopPropagation()
    const sentences = parsedParagraphs[paragraphIndex] || []
    const sentence = sentences[sentenceIndex]
    const sentenceText = sentence?.text ?? ''

    // Completing a phrase span selection (zero-drag mobile gesture!).
    if (phraseStart && phraseStart.paragraphIndex === paragraphIndex) {
      const start = Math.min(phraseStart.tokenIndex, tokenIndex)
      const end = Math.max(phraseStart.tokenIndex, tokenIndex)
      const spanText = extractSpanText(sentences, start, end)
      onChangeTextMarks(
        textMarks.map((m) =>
          m.id === phraseStart.markId
            ? {
                ...m,
                scope: start === end ? 'word' : 'phrase',
                startTokenIndex: start,
                endTokenIndex: end,
                text: spanText || wordText,
                sentenceText,
              }
            : m,
        ),
      )
      setActiveMarkId(phraseStart.markId)
      setPhraseStart(null)
      return
    }

    const existing = findMarkForToken(paragraphIndex, tokenIndex)
    if (existing) {
      // Tapping an already marked word selects it to view/edit reasons or unlock dictionary post-grading.
      setActiveMarkId(existing.id)
      return
    }

    // One tap immediately blind-marks in amber without blocking reading flow.
    markIdSeqRef.current += 1
    const newMark: EnglishTextMark = {
      id: `m-${paragraphIndex}-${tokenIndex}-${markIdSeqRef.current}`,
      scope: 'word',
      text: wordText,
      paragraphIndex,
      sentenceIndex,
      startTokenIndex: tokenIndex,
      endTokenIndex: tokenIndex,
      sentenceText,
      reasons: [],
      note: '',
    }
    onChangeTextMarks([...textMarks, newMark])
    setActiveMarkId(newMark.id)
  }

  function expandActiveMarkToSentence() {
    if (!activeMark) return
    const sentences = parsedParagraphs[activeMark.paragraphIndex] || []
    const sentence = sentences[activeMark.sentenceIndex]
    if (!sentence) return
    onChangeTextMarks(
      textMarks.map((m) =>
        m.id === activeMark.id
          ? {
              ...m,
              scope: 'sentence',
              startTokenIndex: sentence.startTokenIndex,
              endTokenIndex: sentence.endTokenIndex,
              text: sentence.text,
              sentenceText: sentence.text,
            }
          : m,
      ),
    )
    setPhraseStart(null)
  }

  function toggleReason(reason: string) {
    if (!activeMark) return
    const exists = activeMark.reasons.includes(reason)
    const nextReasons = exists
      ? activeMark.reasons.filter((r) => r !== reason)
      : [...activeMark.reasons, reason]
    onChangeTextMarks(
      textMarks.map((m) => (m.id === activeMark.id ? { ...m, reasons: nextReasons } : m)),
    )
  }

  function updateNote(note: string) {
    if (!activeMark) return
    onChangeTextMarks(textMarks.map((m) => (m.id === activeMark.id ? { ...m, note } : m)))
  }

  function removeActiveMark() {
    if (!activeMark) return
    onChangeTextMarks(textMarks.filter((m) => m.id !== activeMark.id))
    setActiveMarkId(null)
    setPhraseStart(null)
  }

  function handleSpeak(key: string, text: string) {
    if (speakingKey === key) {
      stopEnglishSpeech()
      setSpeakingKey(null)
      return
    }
    const ok = speakEnglishText(text, () => setSpeakingKey((cur) => (cur === key ? null : cur)))
    if (ok) setSpeakingKey(key)
  }

  const speechReady = isSpeechSupported()
  const reasonChoices =
    activeMark?.scope === 'sentence' ? SENTENCE_MARK_REASONS : WORD_MARK_REASONS

  return (
    <div className="relative flex h-full flex-col">
      {/* Compact top bar inside article pane */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-card/90 px-4 py-2 text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="font-medium text-foreground">{passage.slot}</span>
          {visibleMarks.length > 0 ? (
            <span className="rounded-full bg-warning-soft px-2 py-0.5 font-medium tabular-nums text-warning-strong">
              已标 {visibleMarks.length}
            </span>
          ) : null}
          {phraseStart ? (
            <span className="rounded-full bg-info-soft px-2 py-0.5 font-medium text-info-strong">
              请点短语末尾词
            </span>
          ) : null}
        </div>

        {canRevealAssistance && speechReady ? (
          <button
            type="button"
            onClick={() => handleSpeak('full', passage.paragraphs.join(' '))}
            className={cn(
              'inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors',
              speakingKey === 'full'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-muted',
            )}
          >
            {speakingKey === 'full' ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
            {speakingKey === 'full' ? '停止朗读' : '全文朗读'}
          </button>
        ) : null}
      </div>

      {/* Scrollable full passage body */}
      <div
        ref={bodyRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6"
        onClick={() => {
          setActiveMarkId(null)
          setPhraseStart(null)
        }}
      >
        <article className="mx-auto max-w-2xl space-y-4 text-[1.03rem] leading-8 text-foreground">
          {parsedParagraphs.map((sentences, pIndex) => {
            const isSpotlight = pIndex === activeParagraphIndex
            return (
              <div
                key={pIndex}
                ref={(node) => {
                  paragraphRefs.current[pIndex] = node
                }}
                className={cn(
                  'rounded-xl px-3 py-2 transition-colors',
                  isSpotlight ? 'border-l-2 border-info bg-info-soft/35' : 'border-l-2 border-transparent',
                )}
              >
                {sentences.map((sentence) => {
                  const sentenceKey = `s-${pIndex}-${sentence.sentenceIndex}`
                  const isEvidence =
                    canRevealAssistance &&
                    Boolean(activeQuestion?.evidenceSentence) &&
                    sentence.text.includes((activeQuestion?.evidenceSentence || '').slice(0, 28))

                  return (
                    <span
                      key={sentence.sentenceIndex}
                      className={cn(
                        'inline',
                        isEvidence && 'rounded bg-success-soft/75 px-0.5',
                      )}
                    >
                      {sentence.tokens.map((token, tIdx) => {
                        if (token.kind === 'gap') {
                          return <span key={tIdx}>{token.text}</span>
                        }

                        if (token.kind === 'blank') {
                          const q = questionByBlankNum.get(token.blankNumber)
                          const selectedId = q ? answers[q.id] : undefined
                          const selectedOpt = q?.options.find((o) => o.id === selectedId)
                          const isCurrentBlank = activeQuestion?.number === token.blankNumber
                          const qRevealed = q ? graded || revealedQuestionIds.has(q.id) : false
                          const isCorrect =
                            q && selectedId
                              ? selectedId.toUpperCase() === q.answer.toUpperCase()
                              : false

                          return (
                            <button
                              key={tIdx}
                              type="button"
                              data-testid={`practice-cloze-blank-${token.blankNumber}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                onSelectQuestionByBlankNumber(token.blankNumber)
                              }}
                              className={cn(
                                'mx-0.5 inline-flex min-h-7 items-center gap-1 rounded-lg border px-2 py-0 text-sm font-medium align-baseline transition-colors',
                                isCurrentBlank
                                  ? 'border-primary bg-primary-soft text-primary-strong ring-2 ring-ring/40'
                                  : qRevealed && selectedId
                                    ? isCorrect
                                      ? 'border-success bg-success-soft text-success-strong'
                                      : 'border-destructive bg-danger-soft text-danger-strong'
                                    : selectedOpt
                                      ? 'border-primary/50 bg-card text-foreground'
                                      : 'border-dashed border-border bg-muted/60 text-muted-foreground',
                              )}
                            >
                              <span className="font-mono text-[11px] opacity-70">{token.blankNumber}</span>
                              <span>{selectedOpt ? selectedOpt.text : '____'}</span>
                            </button>
                          )
                        }

                        const mark = findMarkForToken(pIndex, token.tokenIndex)
                        const isSelectedMark = mark && mark.id === activeMarkId
                        return (
                          <button
                            key={tIdx}
                            type="button"
                            data-testid="practice-word-token"
                            data-marked={mark ? 'true' : 'false'}
                            onClick={(event) =>
                              handleWordTap(
                                pIndex,
                                sentence.sentenceIndex,
                                token.tokenIndex,
                                token.text,
                                event,
                              )
                            }
                            className={cn(
                              'inline rounded px-0.5 py-0 text-left align-baseline transition-colors',
                              'hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              mark && 'bg-warning-soft text-warning-strong',
                              isSelectedMark && 'ring-2 ring-warning',
                            )}
                          >
                            {token.text}
                          </button>
                        )
                      })}

                      {canRevealAssistance && speechReady ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleSpeak(sentenceKey, sentence.text)
                          }}
                          title="单句点读"
                          aria-label="单句点读"
                          className={cn(
                            'ml-1 inline-flex size-6 items-center justify-center rounded-md align-middle text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                            speakingKey === sentenceKey && 'bg-primary-soft text-primary-strong',
                          )}
                        >
                          <Volume2 className="size-3.5" />
                        </button>
                      ) : null}
                      <span> </span>
                    </span>
                  )
                })}
              </div>
            )
          })}
        </article>
      </div>

      {/* Zero-drag floating capsule bar for active blind mark */}
      {activeMark ? (
        <div
          className="shrink-0 border-t border-warning/40 bg-popover px-3.5 py-2 shadow-soft lg:py-3"
          data-testid="english-mark-popover"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 lg:flex-wrap">
            <div className="flex min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&>button]:shrink-0 [&>button]:whitespace-nowrap">
              <span className="truncate text-sm font-semibold text-warning-strong">
                {activeMark.text}
              </span>
              {activeMark.scope !== 'sentence' ? (
                <>
                  <button
                    type="button"
                    onClick={expandActiveMarkToSentence}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs text-foreground hover:bg-muted"
                  >
                    <Expand className="size-3.5" />
                    扩选整句
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPhraseStart({
                        markId: activeMark.id,
                        paragraphIndex: activeMark.paragraphIndex,
                        tokenIndex: activeMark.startTokenIndex,
                      })
                    }
                    className={cn(
                      'inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 text-xs',
                      phraseStart?.markId === activeMark.id
                        ? 'border-info bg-info-soft text-info-strong'
                        : 'border-border bg-background text-foreground hover:bg-muted',
                    )}
                  >
                    <Link2 className="size-3.5" />
                    连选短语
                  </button>
                </>
              ) : null}
              {canRevealAssistance ? (
                <button
                  type="button"
                  onClick={(e) => onLookupWord(activeMark.text, e)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-primary/40 bg-primary-soft px-2.5 text-xs font-medium text-primary-strong"
                >
                  <Search className="size-3.5" />
                  查词释义
                </button>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={removeActiveMark}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs text-destructive hover:bg-danger-soft"
              >
                <Trash2 className="size-3.5" />
                撤销
              </button>
              <button
                type="button"
                onClick={() => setActiveMarkId(null)}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-foreground px-2.5 text-xs text-background"
              >
                <Check className="size-3.5" />
                收起
              </button>
            </div>
          </div>

          {/* Multi-select reason chips */}
          <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none] lg:flex-wrap [&>button]:shrink-0 [&>button]:whitespace-nowrap">
            {reasonChoices.map((reason) => {
              const selected = activeMark.reasons.includes(reason)
              return (
                <button
                  key={reason}
                  type="button"
                  onClick={() => toggleReason(reason)}
                  className={cn(
                    'min-h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                    selected
                      ? 'border-warning bg-warning-soft text-warning-strong'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {reason}
                </button>
              )
            })}
          </div>

          {/* Optional one-line note */}
          <input
            type="text"
            value={activeMark.note ?? ''}
            onChange={(e) => updateNote(e.target.value)}
            placeholder="一句话备注（可选）"
            className="mt-2 h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      ) : null}
    </div>
  )
}
