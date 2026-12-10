import { ProfileLayout } from '@/modules/settings/ui/profile/ProfileLayout'
import { EngineHealthView } from '@/modules/learning-engine/public'

export default function LearningEnginePage() {
  return (
    <ProfileLayout title="学习引擎" description="它凭什么决定你刷什么题：回放成绩、知识结构、AI 用量，全部摊开。">
      <EngineHealthView />
    </ProfileLayout>
  )
}
