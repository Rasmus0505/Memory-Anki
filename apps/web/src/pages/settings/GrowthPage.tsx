import { ProfileLayout } from '@/modules/settings/ui/profile/ProfileLayout'
import { GrowthReportView } from '@/modules/learning-engine/public'

export default function GrowthPage() {
  return (
    <ProfileLayout title="成长" description="记得更久、版图扩张、老毛病消失、变快变稳——都和你自己的过去比。">
      <GrowthReportView />
    </ProfileLayout>
  )
}
