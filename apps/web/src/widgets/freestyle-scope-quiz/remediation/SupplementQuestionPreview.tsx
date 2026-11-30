import { useState, type Dispatch, type SetStateAction } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { buildDraftFromForm, canManuallyEditQuestion, QuizQuestionEditForm, type QuizQuestionFormState } from '@/modules/quiz/public'
import { getQuestionTypeLabel } from '@/modules/quiz/ui/palace-quiz/model/palaceQuizPage'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { formatQuizCorrectAnswer } from '@/widgets/quiz-wrong-export/quizAnswerCopyText'
import type { RemediationQuestionItem } from './remediationJsonParser'

export function SupplementQuestionPreview({ candidates, setCandidates, palaceTitleById, showPalace, editingId, setEditingId }: {
  candidates: RemediationQuestionItem[]
  setCandidates: Dispatch<SetStateAction<RemediationQuestionItem[]>>
  palaceTitleById: ReadonlyMap<number, string>
  showPalace: boolean
  editingId: number | null
  setEditingId: Dispatch<SetStateAction<number | null>>
}) {
  const [inlineStem, setInlineStem] = useState('')
  const [inlineAnalysis, setInlineAnalysis] = useState('')
  const handleStartEdit = (item: RemediationQuestionItem) => {
    setEditingId(item.id)
    setInlineStem(item.stem)
    setInlineAnalysis(item.analysis)
  }

  const handleSaveStandardEdit = (item: RemediationQuestionItem, form: QuizQuestionFormState) => {
    const draft = buildDraftFromForm(form)
    setCandidates((prev) => prev.map((entry) => (
      entry.id === item.id
        ? {
            ...entry,
            question_type: draft.question_type,
            stem: draft.stem,
            options: draft.options,
            answer_payload: draft.answer_payload,
            analysis: draft.analysis,
          }
        : entry
    )))
    setEditingId(null)
  }

  const handleSaveInlineEdit = (itemId: number) => {
    const trimmedStem = inlineStem.trim()
    if (!trimmedStem) {
      toast.error('题干不能为空')
      return
    }
    setCandidates((prev) => prev.map((entry) => (
      entry.id === itemId
        ? { ...entry, stem: trimmedStem, analysis: inlineAnalysis.trim() }
        : entry
    )))
    setEditingId(null)
  }

  const handleRemoveCandidate = (itemId: number) => {
    setCandidates((prev) => prev.filter((entry) => entry.id !== itemId))
    if (editingId === itemId) setEditingId(null)
  }


  return <>
              {candidates.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  暂无待导入题目
                </div>
              ) : (
                candidates.map((item, idx) => {
                  const isEditing = editingId === item.id
                  const palaceTitle = item.palace_id ? palaceTitleById.get(item.palace_id) : null
                  const answerText = formatQuizCorrectAnswer(item)
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border/70 bg-card/60 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] text-muted-foreground">#{idx + 1}</span>
                          {showPalace && palaceTitle ? (
                            <Badge variant="outline" className="max-w-[160px] truncate text-[10.5px]">
                              {palaceTitle}
                            </Badge>
                          ) : null}
                          {item.remediationMeta.tier ? (
                            <Badge variant="secondary" className="font-mono text-[10.5px]">
                              {item.remediationMeta.tier.slice(0, 2).toUpperCase()}
                            </Badge>
                          ) : null}
                          <Badge variant="outline" className="text-[10.5px]">
                            {getQuestionTypeLabel(item.question_type)}
                          </Badge>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant={isEditing ? 'secondary' : 'ghost'}
                            className="size-7"
                            aria-label="编辑题目"
                            onClick={() => (isEditing ? setEditingId(null) : handleStartEdit(item))}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-muted-foreground hover:text-destructive"
                            aria-label="移除题目"
                            onClick={() => handleRemoveCandidate(item.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>

                      {isEditing ? (
                        canManuallyEditQuestion(item.question_type) ? (
                          <QuizQuestionEditForm
                            question={item}
                            onSave={(form) => handleSaveStandardEdit(item, form)}
                            onCancel={() => setEditingId(null)}
                          />
                        ) : (
                          <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-2.5">
                            <Textarea
                              value={inlineStem}
                              onChange={(e) => setInlineStem(e.target.value)}
                              rows={2}
                              placeholder="题干"
                              className="text-xs"
                            />
                            <Textarea
                              value={inlineAnalysis}
                              onChange={(e) => setInlineAnalysis(e.target.value)}
                              rows={2}
                              placeholder="解析"
                              className="text-xs"
                            />
                            <div className="flex justify-end gap-1.5">
                              <Button type="button" size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                                取消
                              </Button>
                              <Button type="button" size="sm" onClick={() => handleSaveInlineEdit(item.id)}>
                                保存
                              </Button>
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="space-y-1.5 text-xs">
                          <p className="font-medium leading-relaxed text-foreground">{item.stem}</p>
                          {item.options.length > 0 ? (
                            <ul className="space-y-0.5 pl-1 text-muted-foreground">
                              {item.options.map((opt) => {
                                const isCorrect = item.answer_payload.correct_option_id === opt.id
                                  || item.answer_payload.correct_option_ids?.includes(opt.id)
                                return (
                                  <li
                                    key={opt.id}
                                    className={cn(isCorrect && 'font-medium text-success-strong')}
                                  >
                                    {opt.id}. {opt.text}
                                  </li>
                                )
                              })}
                            </ul>
                          ) : answerText ? (
                            <p className="text-[11.5px] text-success-strong">答案：{answerText}</p>
                          ) : null}
                          {item.analysis ? (
                            <p className="rounded-md bg-muted/40 px-2 py-1 text-[11.5px] text-muted-foreground">
                              {item.analysis}
                            </p>
                          ) : null}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
  </>
}
