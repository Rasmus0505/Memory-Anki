import { describe, expect, it } from 'vitest'
import { detectPitch, frameRms, SpeechGate, summarizeFrames, takeLimits, type VoiceFrame } from './voice'
import { resumeIndex, stepAfterListen, stepAfterRecord, stepAfterReview, stepOnEnter } from './flow'

function tone(hz: number, rate = 48_000, size = 2048, amplitude = 0.4) {
  const samples = new Float32Array(size)
  for (let i = 0; i < size; i += 1) {
    // A voiced-like tone: fundamental plus two weaker harmonics.
    const phase = (2 * Math.PI * hz * i) / rate
    samples[i] = (amplitude * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase))) / 1.75
  }
  return samples
}

describe('detectPitch', () => {
  it.each([110, 196, 262])('finds the fundamental of a %i Hz voice-like tone', (hz) => {
    const found = detectPitch(tone(hz), 48_000)
    expect(found).not.toBeNull()
    expect(Math.abs((found as number) - hz) / hz).toBeLessThan(0.02)
  })

  it('stays silent on silence and on white noise', () => {
    expect(detectPitch(new Float32Array(2048), 48_000)).toBeNull()
    let seed = 7
    const noise = new Float32Array(2048).map(() => {
      seed = (seed * 16807) % 2147483647
      return (seed / 2147483647 - 0.5) * 0.6
    })
    expect(detectPitch(noise, 48_000)).toBeNull()
  })
})

describe('summarizeFrames', () => {
  const frames = (spec: Array<[number, number | null]>): VoiceFrame[] =>
    spec.map(([rms, hz], index) => ({ t: index * 20, rms, hz }))

  it('trims silence and centres pitch on the speaker so voices compare by melody', () => {
    const melody = (base: number): Array<[number, number | null]> => [
      [0.0005, null], [0.0005, null], [0.0005, null],
      ...[1, 1, 2, 2, 2, 1, 1].map((ratio): [number, number | null] => [0.2, base * ratio]),
      [0.0005, null], [0.0005, null], [0.0005, null],
    ]
    const low = summarizeFrames(frames(melody(100)), 40)
    const high = summarizeFrames(frames(melody(220)), 40)
    expect(low.pitch).toEqual(high.pitch)
    expect(low.pitch.filter((value) => value != null)).toEqual([0, 0, 12, 12, 12, 0, 0])
    // Leading silence beyond the 2-frame pad is cut away.
    expect(low.env.length).toBe(11)
    expect(low.ms).toBe(200)
  })

  it('returns an empty track when nothing was said', () => {
    expect(summarizeFrames([]).env).toEqual([])
  })
})

describe('SpeechGate', () => {
  const run = (gate: SpeechGate, rmsAt: (t: number) => number, until: number) => {
    let state = gate.state
    for (let t = 0; t <= until && state !== 'done' && state !== 'no-speech'; t += 20) state = gate.push(t, rmsAt(t))
    return state
  }

  it('ends a take after speech followed by silence', () => {
    const gate = new SpeechGate({ silenceMs: 600, noSpeechMs: 4000, maxMs: 10_000 })
    expect(run(gate, (t) => (t > 500 && t < 1800 ? 0.2 : 0.002), 5000)).toBe('done')
  })

  it('gives up when the learner never speaks', () => {
    const gate = new SpeechGate({ silenceMs: 600, noSpeechMs: 2000, maxMs: 10_000 })
    expect(run(gate, () => 0.002, 5000)).toBe('no-speech')
  })

  it('in speak-along mode keeps listening until the original is over', () => {
    const gate = new SpeechGate(takeLimits(3000, 'overlap'))
    let endedAt = -1
    for (let t = 0; t < 8000; t += 20) {
      if (gate.push(t, t > 300 && t < 1000 ? 0.2 : 0.002) === 'done') {
        endedAt = t
        break
      }
    }
    expect(endedAt).toBeGreaterThanOrEqual(3000)
  })
})

describe('shadow flow', () => {
  it('auto echo listens, records, reviews, then counts down', () => {
    const flow = { gear: 'auto', rhythm: 'echo' } as const
    expect(stepOnEnter(flow)).toBe('listen')
    expect(stepAfterListen(flow)).toBe('record')
    expect(stepAfterRecord(true)).toBe('review')
    expect(stepAfterReview(flow)).toBe('decide')
  })

  it('manual never moves on by itself', () => {
    const flow = { gear: 'manual', rhythm: 'echo' } as const
    expect(stepAfterListen(flow)).toBe('wait')
    expect(stepAfterReview(flow)).toBe('wait')
    expect(stepAfterRecord(false)).toBe('wait')
  })

  it('speak-along records while the original plays', () => {
    expect(stepOnEnter({ gear: 'auto', rhythm: 'overlap' })).toBe('listen+record')
  })

  it('resumes at the first unpassed sentence', () => {
    expect(resumeIndex(5, 1, new Set([1, 2]))).toBe(3)
    expect(resumeIndex(3, 9, new Set())).toBe(2)
    expect(resumeIndex(2, 0, new Set([0, 1]))).toBe(0)
  })
})

it('frameRms of a full-scale square wave is 1', () => {
  expect(frameRms(new Float32Array([1, -1, 1, -1]))).toBe(1)
})
