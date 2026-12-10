import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Switch } from '@/shared/components/ui/switch'
import { toast } from '@/shared/feedback/toast'
import { createSciencePalaceApi, getSciencePalaceApi } from '../api/learningEngineApi'
import { SCIENCE_CARDS } from '../model/science'
import type { SciencePalaceStatus } from '../model/types'
import { ScienceCardView } from './ScienceCardView'

/** 科普卡库 + 「学习科学」宫殿：一键把 16 张卡做成题，和普通宫殿一样进刷题流，可随时关。 */
export function ScienceLibrary({ enabled, onToggle }: { enabled: boolean; onToggle: (on: boolean) => void }) {
  const [status, setStatus] = useState<SciencePalaceStatus | null>(null)
  const [creating, setCreating] = useState(false)
  const [showCards, setShowCards] = useState(false)

  useEffect(() => {
    void getSciencePalaceApi().then(setStatus).catch(() => undefined)
  }, [])

  const create = async () => {
    setCreating(true)
    try {
      const next = await createSciencePalaceApi()
      setStatus(next)
      toast.success('「学习科学」宫殿建好了', { description: `${next.cards} 个单元、${next.questions} 道题，会像普通宫殿一样从预习开始出现。` })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '没能建好，稍后再试')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><BookOpen className="size-4 text-muted-foreground" />它背后的学习科学</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {status?.palace_id != null ? (
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-medium">科普卡进刷题流</div>
              <p className="text-muted-foreground">
                知识库里的「学习科学」宫殿，{status.questions} 道题。教育心理学考到这些概念时，等于在用自己的学习过程复习它们。
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={onToggle} aria-label="科普卡进刷题流" />
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted-foreground">把 {SCIENCE_CARDS.length} 张卡做成一座「学习科学」宫殿，每张卡两道题，和普通宫殿一样进刷题流。不调用 AI。</p>
            <Button size="sm" onClick={() => void create()} disabled={creating}>{creating ? '正在建…' : '做成题目'}</Button>
          </div>
        )}
        {showCards ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {SCIENCE_CARDS.map((card) => <ScienceCardView key={card.id} card={card} variant="page" />)}
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setShowCards(true)}>展开 {SCIENCE_CARDS.length} 张科普卡</Button>
        )}
      </CardContent>
    </Card>
  )
}
