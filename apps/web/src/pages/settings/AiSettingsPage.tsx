import ProfileAiPage from '@/modules/settings/ui/profile/ProfileAiPage'
import { AttackPackPlanPanel } from '@/widgets/quiz-wrong-export/AttackPackPlanPanel'

export default function AiSettingsPage() {
  return <ProfileAiPage plansPanel={<AttackPackPlanPanel />} />
}
