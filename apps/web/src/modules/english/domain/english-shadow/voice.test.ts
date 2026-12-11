import { describe, expect, it } from 'vitest'
import { detectPitch, frameRms, SpeechGate, summarizeFrames, type VoiceFrame } from './voice'
import { HOLD_MIN_MS, judgeTake, resumeIndex, takeCapMs } from './flow'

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
})

describe('take length cap', () => {
  it('ends at most two seconds after the original sentence', () => {
    expect(takeCapMs(3000, 1)).toBe(5000)
    expect(takeCapMs(12_000, 1)).toBe(14_000)
  })

  it('follows playback speed: a 4 s sentence at 0.25x plays for 16 s, so the take may run 18 s', () => {
    expect(takeCapMs(4000, 0.25)).toBe(18_000)
  })

  it('a sentence at 1.5x gets a shorter take than at 1x', () => {
    expect(takeCapMs(4000, 1.5)).toBeLessThan(takeCapMs(4000, 1))
  })
})

describe('shadow flow', () => {
  it('a tap is not a take', () => {
    expect(judgeTake({ ms: HOLD_MIN_MS - 1, heardSpeech: true, metered: true })).toBe('too-short')
  })

  it('drops a silent take only when the meter was really listening', () => {
    expect(judgeTake({ ms: 2000, heardSpeech: false, metered: true })).toBe('silent')
    expect(judgeTake({ ms: 2000, heardSpeech: false, metered: false })).toBe('keep')
    expect(judgeTake({ ms: 2000, heardSpeech: true, metered: true })).toBe('keep')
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
