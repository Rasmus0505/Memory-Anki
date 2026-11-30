import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Eye, Search, Volume2 } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cue } from '@/shared/fx'
import { cn } from '@/shared/lib/utils'
import { EnglishLookupPanel, useEnglishLookup } from '@/modules/english-lookup/public'
import {
  getEnglishPracticeReviewPoolApi,
  rateEnglishPracticeReviewItemApi,
} from '../../domain/english-entity/api'
import { isSpeechSupported, speakEnglishText, stopEnglishSpeech } from './englishSpeech'
import type { EnglishReviewPoolItem, EnglishReviewPoolResponse } from '../../domain/english-practice/types'
import { EnglishZoneLayout } from '../english-shell'

function itemTypeLabel(type: EnglishReviewPoolItem['itemType']): string {
  if (type === 'word') return '词/短语'
  if (type === 'sentence') return '长难句'
  return '命题陷阱'
}

function maskTargetInSentence(sentence: string, target: string): string {
  if (!sentence || !target) return sentence
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return sentence.replace(new RegExp(escaped, 'gi'), '________')
}

export default function EnglishPracticeReviewView() {
  const [pool, setPool] = useState<EnglishReviewPoolResponse | null>(null)
  const [filterMode, setFilterMode] = useState<'due' | 'all'>('due')
  const [loading, setLoading] = useState(true)
  const [revealed, setRevealed] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [sessionDoneCount, setSessionDoneCount] = useState(0)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const lookup = useEnglishLookup({ isActive: true })

  const loadPool = useCallback(async (onlyDue: boolean) => {
    setLoading(true)
    try {
      const data = await getEnglishPracticeReviewPoolApi(onlyDue)
      setPool(data)
      setActiveIndex(0)
      setRevealed(false)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadPool(filterMode === 'due')
    return () => stopEnglishSpeech()
  }, [filterMode, loadPool])

  const items = useMemo(() => pool?.items ?? [], [pool])
  const current = items[activeIndex] ?? null

  async function handleRate(rating: 'again' | 'good' | 'easy') {
    if (!current) return
    if (cardRef.current) {
      cue(rating === 'again' ? 'answer.wrong' : 'answer.correct', { paper: cardRef.current })
    }
    await rateEnglishPracticeReviewItemApi(current.id, rating)
    setSessionDoneCount((c) => c + 1)
    setRevealed(false)

    if (filterMode === 'due') {
      const remaining = items.filter((it) => it.id !== current.id)
      setPool((prev) =>
        prev
          ? {
              ...prev,
              items: remaining,
              dueCount: Math.max(0, prev.dueCount - 1),
            }
          : prev,
      )
      setActiveIndex(0)
      if (remaining.length === 0) cue('round.complete', {})
    } else {
      setActiveIndex((idx) => (idx + 1 < items.length ? idx + 1 : 0))
    }
  }

  return (
    <EnglishZoneLayout zone="hub" title="英语卡点回访池" description="" showZoneNav={false}>
      <div className="mx-auto flex max-w-2xl flex-col gap-4" data-testid="english-practice-review-pool">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link to="/english/practice">
              <ArrowLeft className="size-4" />
              返回英语刷题流
            </Link>
          </Button>

          <div className="inline-flex rounded-lg border border-border bg-muted p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode('due')}
              className={cn(
                'rounded-md px-3 py-1 font-medium',
                filterMode === 'due' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground',
              )}
            >
              到期回访（{pool?.dueCount ?? 0}）
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={cn(
                'rounded-md px-3 py-1 font-medium',
                filterMode === 'all' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground',
              )}
            >
              全部卡点（{pool?.totalCount ?? 0}）
            </button>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            正在整理回访卡点…
          </div>
        ) : !current ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 text-center shadow-soft">
            <CheckCircle2 className="size-8 text-success" />
            <div className="font-display text-lg font-semibold text-foreground">
              {sessionDoneCount > 0 ? `本轮已回访 ${sessionDoneCount} 条卡点` : '暂无到期英语卡点'}
            </div>
            <div className="flex gap-2">
              {filterMode === 'due' && (pool?.totalCount ?? 0) > 0 ? (
                <Button variant="outline" size="sm" onClick={() => setFilterMode('all')}>
                  翻看全部卡点
                </Button>
              ) : null}
              <Button asChild size="sm">
                <Link to="/english/practice">去刷真题</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div
            ref={cardRef}
            className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-soft sm:p-6"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-ai-accent-soft px-2 py-0.5 font-medium text-ai-accent">
                  {itemTypeLabel(current.itemType)}
                </span>
                <span>
                  {current.year} 年 · {current.passageTitle}
                </span>
              </div>
              <span className="font-mono tabular-nums">
                {activeIndex + 1} / {items.length}
              </span>
            </div>

            {/* Active recall prompt */}
            <div className="rounded-xl border border-border/70 bg-background p-4">
              {current.itemType === 'word' ? (
                <>
                  <div className="font-display text-2xl font-semibold text-foreground">
                    {current.text}
                  </div>
                  {current.contextSentence ? (
                    <p className="mt-2.5 text-sm leading-7 text-muted-foreground">
                      {revealed
                        ? current.contextSentence
                        : maskTargetInSentence(current.contextSentence, current.text)}
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  <p className="text-base leading-8 text-foreground">
                    {current.contextSentence || current.text}
                  </p>
                </>
              )}

              {current.reasons.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {current.reasons.map((r) => (
                    <span
                      key={r}
                      className="rounded-md bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-strong"
                    >
                      {r}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Reveal / Answer Panel */}
            {!revealed ? (
              <Button
                className="min-h-11 gap-2"
                onClick={() => setRevealed(true)}
                data-testid="english-review-reveal"
              >
                <Eye className="size-4" />
                先回忆 · 点击核对
              </Button>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-ai-border/60 bg-ai-surface p-3.5 text-sm">
                  {current.aiExplanation?.contextMeaning ? (
                    <div className="font-medium text-ai-accent">
                      {current.aiExplanation.contextMeaning}
                    </div>
                  ) : null}
                  {current.aiExplanation?.structureSkeleton ? (
                    <div className="mt-1 leading-relaxed text-foreground">
                      {current.aiExplanation.structureSkeleton}
                    </div>
                  ) : null}
                  {current.itemType === 'trap' ? (
                    <div className="font-medium text-foreground">{current.text}</div>
                  ) : null}
                  {current.note ? (
                    <div className="mt-1.5 text-xs text-muted-foreground">备注：{current.note}</div>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {current.itemType === 'word' ? (
                      <button
                        type="button"
                        onClick={(e) => lookup.handleTokenClick(current.text, e)}
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground hover:bg-muted"
                      >
                        <Search className="size-3.5" />
                        查词典
                      </button>
                    ) : null}
                    {isSpeechSupported() ? (
                      <button
                        type="button"
                        onClick={() => speakEnglishText(current.contextSentence || current.text)}
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground hover:bg-muted"
                      >
                        <Volume2 className="size-3.5" />
                        听原句
                      </button>
                    ) : null}
                    <Link
                      to={`/english/practice/${encodeURIComponent(current.passageId)}`}
                      className="inline-flex min-h-8 items-center rounded-lg border border-border bg-background px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    >
                      回原篇
                    </Link>
                  </div>
                </div>

                {/* Spaced rating buttons */}
                <div className="grid grid-cols-3 gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void handleRate('again')}
                    className="min-h-11 border-destructive/40 text-destructive hover:bg-danger-soft"
                  >
                    忘记 · 1天
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => void handleRate('good')}
                    className="min-h-11 border-success/40 text-success-strong hover:bg-success-soft"
                  >
                    记得 · 推远
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => void handleRate('easy')}
                    className="min-h-11 border-info/40 text-info-strong hover:bg-info-soft"
                  >
                    秒懂 · 拉长
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <EnglishLookupPanel lookup={lookup} />
    </EnglishZoneLayout>
  )
}
