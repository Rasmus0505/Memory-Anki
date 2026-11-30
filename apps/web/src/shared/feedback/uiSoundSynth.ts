import { SOUND_LAYERS, playLayeredSound } from '@/shared/feedback/soundEngine'

export type UiSound = 'wood' | 'wood-soft' | 'toggle-on' | 'toggle-off' | 'paper' | 'swish' | 'chime' | 'thud'

export function synthUiSound(sound: UiSound, volume: number) {
  if (volume <= 0) return
  switch (sound) {
    case 'wood':
      playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', volume, (p) => {
        p.n(3, 0, 0.6, 0.07)
      })
      break
    case 'wood-soft':
      playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', volume, (p) => {
        p.n(4, 0, 0.5, 0.05)
      })
      break
    case 'toggle-on':
      playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', volume, (p) => {
        p.n(0, 0, 0.5, 0.06)
        p.n(3, 55, 0.6, 0.09)
      })
      break
    case 'toggle-off':
      playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', volume, (p) => {
        p.n(3, 0, 0.5, 0.06)
        p.n(0, 55, 0.5, 0.09)
      })
      break
    case 'paper':
      playLayeredSound(SOUND_LAYERS.touch('tick'), 'action', volume, (p) => {
        p.fx.paper(0, 'fwd', 0.6)
        p.n(4, 70, 0.2, 0.05)
      })
      break
    case 'swish':
      playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', volume, (p) => {
        p.fx.whoosh(0, 110, 'up', 0.4)
        p.n(3, 60, 0.25, 0.05)
      })
      break
    case 'thud':
      playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', volume, (p) => {
        p.n(-2, 0, 0.6, 0.22)
        p.n(-4, 90, 0.5, 0.3)
      })
      break
    case 'chime':
      playLayeredSound(SOUND_LAYERS.result, 'result', volume, (p) => {
        p.n(0, 0, 0.6, 0.35)
        p.n(2, 70, 0.6, 0.35)
        p.n(3, 140, 0.7, 0.6)
      })
      break
  }
}
