import * as React from 'react'
import { Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { ProfileLayout } from '@/modules/settings/ui/profile/ProfileLayout'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Switch } from '@/shared/components/ui/switch'
import type { MindMapFeedbackEvent } from '@/shared/feedback/feedbackEvents'
import { useMindMapFeedbackAudio } from '@/shared/feedback/mindmap-audio/useMindMapFeedback'
import {
  DEFAULT_REVIEW_FEEDBACK_SETTINGS,
  REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT,
  REVIEW_FEEDBACK_VOLUME_MAX,
  readReviewFeedbackSettings,
  writeReviewFeedbackSettings,
  type ReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import { useAutosaveDocument } from '@/shared/hooks/useAutosaveDocument'
import { useUnsavedChangesGuard } from '@/shared/hooks/useUnsavedChangesGuard'

function cloneSettings(settings: ReviewFeedbackSettings) {
  return JSON.parse(JSON.stringify(settings)) as ReviewFeedbackSettings
}

// 试听按真实场景命名，由轻到重；不暴露 L1–L4 这类内部分层。
const PREVIEW_SOUNDS: ReadonlyArray<{ label: string; event: MindMapFeedbackEvent }> = [
  { label: '点一下', event: 'node_select' },
  { label: '翻页展开', event: 'category_expand' },
  { label: '答对', event: 'quiz_result_correct' },
  { label: '答错', event: 'quiz_result_incorrect' },
  { label: '全部完成', event: 'all_clear_ready' },
]

export default function ProfileFeedbackPage() {
  const initial = React.useMemo(() => readReviewFeedbackSettings(), [])
  const [savedSettings, setSavedSettings] = React.useState<ReviewFeedbackSettings>(() => cloneSettings(initial))
  const [draftSettings, setDraftSettings] = React.useState<ReviewFeedbackSettings>(() => cloneSettings(initial))
  const audio = useMindMapFeedbackAudio(draftSettings.soundEnabled, draftSettings.volume)
  const isDirty = React.useMemo(
    () => JSON.stringify(savedSettings) !== JSON.stringify(draftSettings),
    [draftSettings, savedSettings],
  )
  const isDirtyRef = React.useRef(isDirty)

  React.useEffect(() => {
    isDirtyRef.current = isDirty
  }, [isDirty])

  React.useEffect(() => {
    const sync = () => {
      const next = readReviewFeedbackSettings()
      setSavedSettings(cloneSettings(next))
      if (!isDirtyRef.current) setDraftSettings(cloneSettings(next))
    }
    window.addEventListener(REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT, sync)
    return () => window.removeEventListener(REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT, sync)
  }, [])

  const updateDraft = React.useCallback(
    (updater: (current: ReviewFeedbackSettings) => ReviewFeedbackSettings) => {
      setDraftSettings((current) => updater(current))
    },
    [],
  )

  const preview = React.useCallback(
    (event: MindMapFeedbackEvent) => {
      audio.playEvent(event, { audioScope: 'global' })
    },
    [audio],
  )

  const { status: autosaveStatus } = useAutosaveDocument({
    value: draftSettings,
    persist: writeReviewFeedbackSettings,
  })
  useUnsavedChangesGuard(autosaveStatus === 'pending' || autosaveStatus === 'saving')

  const reset = React.useCallback(() => {
    setDraftSettings(cloneSettings(DEFAULT_REVIEW_FEEDBACK_SETTINGS))
  }, [])

  return (
    <ProfileLayout title="反馈中心">
      <div className="space-y-6 pb-24">
        <Card className="overflow-hidden border-primary/25 bg-gradient-to-br from-primary/[0.08] via-card to-card">
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                {draftSettings.soundEnabled ? <Volume2 className="size-5 text-primary" /> : <VolumeX className="size-5 text-muted-foreground" />}
                声音反馈
              </CardTitle>
              <Switch
                checked={draftSettings.soundEnabled}
                onCheckedChange={(soundEnabled) => updateDraft((current) => ({ ...current, soundEnabled }))}
                aria-label="声音反馈"
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-xs text-muted-foreground">试听</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {PREVIEW_SOUNDS.map((item) => (
                <Button
                  key={item.event}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => preview(item.event)}
                  disabled={!draftSettings.soundEnabled}
                >
                  <Play className="mr-1.5 size-3.5" />
                  {item.label}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 p-4">
              <span className="shrink-0 text-xs text-muted-foreground">全局音量</span>
              <Input
                type="range"
                min="0"
                max={String(REVIEW_FEEDBACK_VOLUME_MAX)}
                step="0.05"
                value={draftSettings.volume}
                aria-label="全局音量"
                onChange={(event) => updateDraft((current) => ({ ...current, volume: Number(event.target.value) }))}
              />
              <span className="w-12 text-right text-sm tabular-nums text-muted-foreground">
                {Math.round(draftSettings.volume * 100)}%
              </span>
            </div>
          </CardContent>
        </Card>

        <div className="sticky bottom-20 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/95 p-3 shadow-lg backdrop-blur sm:bottom-4">
          <span className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {autosaveStatus === 'saving' || autosaveStatus === 'pending'
              ? '正在保存…'
              : autosaveStatus === 'error'
                ? '保存失败，请检查本机服务后重试'
                : autosaveStatus === 'saved'
                  ? '已保存'
                  : null}
          </span>
          <Button type="button" variant="outline" onClick={reset}>
            <RotateCcw className="mr-2 size-4" />
            恢复默认
          </Button>
        </div>
      </div>
    </ProfileLayout>
  )
}
