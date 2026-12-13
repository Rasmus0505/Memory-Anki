import { cue } from '@/shared/fx'
import { APP_EVENT_NAMES, emitAppEvent } from '@/shared/events/appEvents'
import { playWebAudioFeedbackEvent } from '@/shared/feedback/mindmap-audio/webAudioFeedback'

export function emitReviewCelebration(args: {
  kind: 'branch_clear' | 'all_clear_ready'
  reducedMotion: boolean
  soundEnabled: boolean
  volume: number
}) {
  if (args.kind === 'all_clear_ready') {
    emitAppEvent(APP_EVENT_NAMES.roundCompleted)
    cue('round.complete', { quiet: args.reducedMotion })
  } else if (args.soundEnabled) {
    playWebAudioFeedbackEvent({ event: args.kind, volume: args.volume })
  }
}
