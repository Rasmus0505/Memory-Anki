import { useCallback, useRef } from 'react'
import { SOUND_LAYERS, playLayeredSound } from '@/shared/feedback/soundEngine'

const KEY_PATTERN = [3, 4, 3, 2, 4, 3] as const

export function useEnglishTypingFeedbackSounds(sound: { enabled: boolean; masterVolume: number }) {
  const keyStepRef = useRef(0)

  const playKeySound = useCallback(() => {
    if (!sound.enabled || sound.masterVolume <= 0) return
    const i = keyStepRef.current
    keyStepRef.current = (i + 1) % KEY_PATTERN.length
    const deg = KEY_PATTERN[i] ?? 3
    const vel = 0.35 + ((i * 37) % 10) / 50
    playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', sound.masterVolume, (p) => {
      p.n(deg, 0, vel, 0.03)
      p.fx.click(0, 0.3)
    })
  }, [sound.enabled, sound.masterVolume])

  /** Backspace: a short downward swish, softer than a wrong answer so erasing never feels like a penalty. */
  const playDeleteSound = useCallback(() => {
    if (!sound.enabled || sound.masterVolume <= 0) return
    playLayeredSound(SOUND_LAYERS.touch('bubble'), 'micro', sound.masterVolume, (p) => {
      p.fx.whoosh(0, 110, 'down', 0.5)
      p.n(-1, 20, 0.35, 0.05)
    })
  }, [sound.enabled, sound.masterVolume])

  const playCorrectSound = useCallback(() => {
    if (!sound.enabled || sound.masterVolume <= 0) return
    playLayeredSound(SOUND_LAYERS.act('kalimba'), 'action', sound.masterVolume, (p) => {
      p.n(3, 0, 0.5, 0.1)
      p.n(5, 50, 0.55, 0.16)
    })
  }, [sound.enabled, sound.masterVolume])

  const playWrongSound = useCallback(() => {
    if (!sound.enabled || sound.masterVolume <= 0) return
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', sound.masterVolume, (p) => {
      p.n(-2, 0, 0.5, 0.14)
      p.n(-4, 70, 0.45, 0.2)
    })
  }, [sound.enabled, sound.masterVolume])

  const playSentenceComplete = useCallback(() => {
    if (!sound.enabled || sound.masterVolume <= 0) return
    playLayeredSound(SOUND_LAYERS.result, 'result', sound.masterVolume, (p) => {
      ;[0, 2, 3, 5].forEach((d, i) => p.n(d, i * 85, 0.6, 0.4))
    })
  }, [sound.enabled, sound.masterVolume])

  return { playKeySound, playDeleteSound, playWrongSound, playCorrectSound, playSentenceComplete }
}
