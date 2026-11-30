import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CardFlowWorkspace } from '@/widgets/card-flow'

function ids(raw: string | null) {
  return (raw ?? '')
    .split(',')
    .map((part) => Number(part))
    .filter((id) => Number.isInteger(id) && id > 0)
}

/** /freestyle：随心刷卡。?palaceId= / ?palaceIds= / ?chapterId= 进来时只看这几个宫殿的卡。 */
export default function CardFlowPage() {
  const [params] = useSearchParams()
  const palaceKey = [...ids(params.get('palaceId')), ...ids(params.get('palaceIds'))].join(',')
  const chapter = ids(params.get('chapterId'))[0] ?? null
  const focus = useMemo(
    () => ({ palaceIds: palaceKey ? palaceKey.split(',').map(Number) : [], chapterId: chapter }),
    [chapter, palaceKey],
  )
  return (
    <div className="h-[100dvh] min-h-0 overflow-hidden">
      <CardFlowWorkspace focus={focus} />
    </div>
  )
}
