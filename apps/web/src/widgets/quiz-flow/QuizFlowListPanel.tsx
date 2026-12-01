import { QuestionListSheet, QuizFlowSettingsBody, quizFlowSettingsSummary, type QuizFlowSettingsPatch } from '@/modules/quiz-flow/public'
import { toast } from '@/shared/feedback/toast'
import { RemediationSettings } from './remediation/RemediationSettings'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

const RATING_NAME: Record<number, string> = { 1: '忘记', 2: '困难', 3: '记得', 4: '简单' }

/**
 * 题单 + 顶部「做题配置」：手机铺满屏幕，电脑从右侧划出。
 * 配置改了立即生效：题单马上按新配置重排，已做的题跟着修正。
 */
export function QuizFlowListPanel({ vm, variant }: { vm: QuizFlowWorkspaceModel; variant: 'phone' | 'drawer' }) {
  const { session, progress, snapshot, remediation } = vm
  if (!session || !progress) return null
  const doc = remediation.doc
  const change = (patch: QuizFlowSettingsPatch) => {
    void vm.store.updateSettings(patch).then((result) => {
      const changed = (result?.unit_ratings ?? []).filter((item) => item.changed)
      if (!changed.length) return
      const names = changed.slice(0, 2).map((item) => `「${item.title}」${RATING_NAME[item.rating] ?? ''}`).join('、')
      toast.info(`已按新规则改写 ${changed.length} 个单元的排期：${names}${changed.length > 2 ? ' 等' : ''}`)
    }).catch((error) => toast.error(error instanceof Error ? error.message : '设置没保存上'))
  }
  const summary = [
    ...quizFlowSettingsSummary(session),
    doc.placement === 'insert' ? '补漏穿插进真题' : '补漏集中在补漏页',
  ]
  return (
    <QuestionListSheet
      session={session}
      progress={progress}
      visible={vm.visible}
      current={vm.position}
      questions={snapshot.questions}
      resumeAt={vm.resumeAt}
      firstOpenAt={vm.firstOpenAt}
      onJump={vm.jumpTo}
      onClose={() => vm.setPanel(null)}
      variant={variant}
      configOpen={vm.panel === 'settings'}
      configSummary={summary}
      config={(
        <QuizFlowSettingsBody
          session={session}
          onChange={change}
          remediation={<RemediationSettings inline doc={doc} aiLabel={remediation.aiLabel} onChange={remediation.changeSettings} />}
        />
      )}
    />
  )
}
