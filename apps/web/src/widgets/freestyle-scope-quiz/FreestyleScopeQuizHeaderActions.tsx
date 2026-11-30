import { BookOpen, MoreHorizontal, RotateCcw } from 'lucide-react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { QuizCopyQuestionsMenu } from '@/widgets/quiz-wrong-export/QuizCopyQuestionsMenu'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/components/ui/dropdown-menu'

/**
 * Right-side actions of the 做题 overlay header — strictly current-question tools.
 * Round-level controls (自动入排期 / 错题优先 / 补漏 / 结束本轮 / 历史) live in the
 * right-hand round console rail so the top bar stays single-line and uncluttered.
 */
export function FreestyleScopeQuizHeaderActions({
  copyPalaceId,
  lookupPalaceId,
  questions,
  wrongQuestions,
  questionStates,
  currentQuestion,
  copyingOutline,
  onCopyOutline,
  onOpenPalace,
  onOpenClearProgress,
  actionsDisabled = false,
}: {
  /** Palace whose mind map 复制导图 reads; usually the current question's palace. */
  copyPalaceId: number | null
  /** Palace 查看宫殿 opens (may be a bound palace override). */
  lookupPalaceId: number | null
  /** 复制题目 copies every question loaded in this window. */
  questions: readonly PalaceQuizQuestion[]
  /** Questions answered wrong so far this round; 导出错题 reads these. */
  wrongQuestions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  currentQuestion: PalaceQuizQuestion | null
  copyingOutline: boolean
  onCopyOutline: (palaceId: number) => void
  onOpenPalace: () => void
  onOpenClearProgress: () => void
  /** 做题配置 panel is open: keep the row, just stop the actions. */
  actionsDisabled?: boolean
}) {
  const hasOutline = copyPalaceId != null

  return (
    <div className="flex min-w-0 items-center justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label="查看宫殿"
        title={lookupPalaceId != null ? '查看宫殿和思维导图' : '当前题目没有所属宫殿'}
        disabled={lookupPalaceId == null || actionsDisabled}
        onClick={onOpenPalace}
      >
        <BookOpen className="size-4" />
        查看宫殿
      </Button>

      <QuizCopyQuestionsMenu
        questions={questions}
        currentQuestion={currentQuestion}
        wrongQuestions={wrongQuestions}
        questionStates={questionStates}
        fallbackPalaceId={copyPalaceId}
        actionsDisabled={actionsDisabled}
      />

      <div className="hidden flex-nowrap items-center justify-end gap-2 sm:flex">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label="清除进度"
          title="清除当前宫殿或全部宫殿的已答记录"
          disabled={actionsDisabled}
          onClick={onOpenClearProgress}
        >
          <RotateCcw className="size-4" />
          <span>清除进度</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="outline" aria-label="更多操作" title="更多操作">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              disabled={copyingOutline || actionsDisabled || !hasOutline}
              onSelect={() => { if (copyPalaceId != null) onCopyOutline(copyPalaceId) }}
            >
              复制导图
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="sm:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="outline" aria-label="更多操作" title="更多操作">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              disabled={copyingOutline || actionsDisabled || !hasOutline}
              onSelect={() => { if (copyPalaceId != null) onCopyOutline(copyPalaceId) }}
            >
              复制导图
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" disabled={actionsDisabled} onSelect={onOpenClearProgress}>
              清除进度
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
