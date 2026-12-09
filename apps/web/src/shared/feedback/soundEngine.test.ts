import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SOUND_LAYERS,
  TIER_GAIN,
  __resetSoundEngineForTests,
  pentatonicHz,
  playLayeredSound,
} from './soundEngine'

describe('soundEngine', () => {
  afterEach(() => {
    __resetSoundEngineForTests()
    vi.unstubAllGlobals()
  })

  it('produces a strictly ascending D major pentatonic scale', () => {
    expect(pentatonicHz(0)).toBeCloseTo(587.33, 2)
    expect(pentatonicHz(-5)).toBeCloseTo(587.33 / 2, 2)
    expect(pentatonicHz(5)).toBeCloseTo(587.33 * 2, 2)
    for (let deg = -8; deg < 10; deg += 1) {
      expect(pentatonicHz(deg + 1)).toBeGreaterThan(pentatonicHz(deg))
    }
  })

  it('keeps strict loudness and layer hierarchy across L1..L4', () => {
    expect(TIER_GAIN.micro).toBeLessThan(TIER_GAIN.action)
    expect(TIER_GAIN.action).toBeLessThan(TIER_GAIN.result)
    expect(TIER_GAIN.result).toBeLessThan(TIER_GAIN.celebrate)

    expect(SOUND_LAYERS.touch('tick').dry).toBe(true)
    expect(SOUND_LAYERS.touch('tick').layers).toHaveLength(1)
    expect(SOUND_LAYERS.act('kalimba').dry).toBeUndefined()
    expect(SOUND_LAYERS.act('kalimba').layers).toHaveLength(1)
    expect(SOUND_LAYERS.result.layers).toHaveLength(2)
    expect(SOUND_LAYERS.celebrate.layers).toHaveLength(3)
  })

  it('renders layered notes and stays silent at zero volume', () => {
    const oscillators: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = []
    class FakeAudioContext {
      state = 'running'
      currentTime = 0
      destination = {}
      createOscillator() {
        const osc = {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        }
        oscillators.push(osc)
        return osc
      }
      createGain() {
        return {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        }
      }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext)

    playLayeredSound(SOUND_LAYERS.celebrate, 'celebrate', 0, (p) => p.n(0, 0, 0.5, 0.2))
    expect(oscillators).toHaveLength(0)

    playLayeredSound(SOUND_LAYERS.celebrate, 'celebrate', 1, (p) => {
      p.n(-5, 0, 0.5, 0.2)
      p.n(0, 40, 0.5, 0.2)
      p.n(3, 80, 0.5, 0.2)
    })
    expect(oscillators.length).toBeGreaterThan(5)
  })

})
