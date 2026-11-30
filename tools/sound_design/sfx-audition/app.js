/* 音效试听台：左列是应用里现在的声音（忠实移植），右边五列是新方案。
 * 新方案共用同一套「旋律配方」，只换音色——选哪一列，整套声音都在同一个调（D 大调五声）里。 */
'use strict'

/* ------------------------------------------------------------------ */
/* 基础节点                                                            */
/* ------------------------------------------------------------------ */

const noiseCache = new WeakMap()
function noiseBuffer(c) {
  let b = noiseCache.get(c)
  if (b) return b
  const len = Math.floor(c.sampleRate * 1)
  b = c.createBuffer(1, len, c.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1
  noiseCache.set(c, b)
  return b
}

function makeIR(c) {
  const len = Math.floor(c.sampleRate * 0.7)
  const ir = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch += 1) {
    const d = ir.getChannelData(ch)
    let prev = 0
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1
      prev = prev * 0.6 + white * 0.4 // 轻微低通，房间更暖
      d[i] = prev * Math.pow(1 - i / len, 3.4)
    }
  }
  return ir
}

function partial(c, o, t, f, amp, a, d, type = 'sine', f0) {
  if (!(amp > 0) || f > 16000 || f < 20) return null
  const os = c.createOscillator()
  os.type = type
  os.frequency.setValueAtTime(f0 || f, t)
  if (f0) os.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.04, d * 0.5))
  const g = c.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(amp, t + a)
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d)
  os.connect(g)
  g.connect(o)
  os.start(t)
  os.stop(t + a + d + 0.05)
  return os
}

function nz(c, o, t, { type = 'bandpass', f = 2000, f2, q = 1, amp = 0.1, a = 0.001, d = 0.02 }) {
  if (!(amp > 0)) return
  const src = c.createBufferSource()
  src.buffer = noiseBuffer(c)
  const fl = c.createBiquadFilter()
  fl.type = type
  fl.Q.value = q
  fl.frequency.setValueAtTime(Math.max(40, f), t)
  if (f2) fl.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + a + d)
  const g = c.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(amp, t + a)
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d)
  src.connect(fl)
  fl.connect(g)
  g.connect(o)
  src.start(t, Math.random() * 0.5)
  src.stop(t + a + d + 0.05)
}

/* ------------------------------------------------------------------ */
/* 新音色家族                                                          */
/* ------------------------------------------------------------------ */

const PENTA = [0, 2, 4, 7, 9]
/** 0 = D5；每 +1 走五声音阶一级，-5 = D4，+5 = D6。 */
function hz(deg) {
  const oct = Math.floor(deg / 5)
  const idx = ((deg % 5) + 5) % 5
  return 587.33 * 2 ** ((oct * 12 + PENTA[idx]) / 12)
}

const FAM = {
  glass: {
    reg: 2,
    tone: 1.2,
    note(c, o, t, f, v, d) {
      const D = Math.max(0.06, d * 1.6)
      partial(c, o, t, f, v * 0.5, 0.002, D)
      partial(c, o, t, f * 1.003, v * 0.14, 0.002, D * 0.8)
      partial(c, o, t, f * 2.32, v * 0.15, 0.002, D * 0.45)
      partial(c, o, t, f * 4.25, v * 0.06, 0.001, D * 0.22)
      partial(c, o, t, f * 6.63, v * 0.025, 0.001, D * 0.12)
      nz(c, o, t, { type: 'highpass', f: 6000, amp: v * 0.05, d: 0.01 })
    },
  },
  kalimba: {
    reg: 1,
    tone: 1,
    note(c, o, t, f, v, d) {
      const D = Math.max(0.08, d * 1.3)
      partial(c, o, t, f, v * 0.55, 0.002, D, 'sine', f * 1.012)
      partial(c, o, t, f * 2.01, v * 0.05, 0.002, D * 0.3)
      partial(c, o, t, f * 5.93, v * 0.12, 0.001, 0.06)
      nz(c, o, t, { type: 'lowpass', f: 1800, amp: v * 0.12, d: 0.012 })
    },
  },
  marimba: {
    reg: 0.5,
    tone: 0.75,
    note(c, o, t, f, v, d) {
      const D = Math.min(0.6, Math.max(0.07, d * 1.1)) * (f < 300 ? 1.2 : 1)
      const lp = c.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 4000
      lp.connect(o)
      partial(c, lp, t, f, v * 0.55, 0.002, D)
      partial(c, lp, t, f * 3.93, v * 0.18, 0.001, D * 0.3)
      partial(c, lp, t, f * 9.2, v * 0.05, 0.001, D * 0.1)
      nz(c, lp, t, { type: 'bandpass', f: 2500, q: 1.5, amp: v * 0.15, d: 0.006 })
    },
  },
  bubble: {
    reg: 1,
    tone: 0.8,
    note(c, o, t, f, v, d) {
      const D = Math.min(0.22, Math.max(0.05, d * 0.8))
      const os = c.createOscillator()
      os.type = 'sine'
      os.frequency.setValueAtTime(f * 0.6, t)
      os.frequency.exponentialRampToValueAtTime(f, t + 0.022)
      os.frequency.exponentialRampToValueAtTime(f * 1.06, t + D)
      const g = c.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(v * 0.55, t + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, t + D + 0.03)
      os.connect(g)
      g.connect(o)
      os.start(t)
      os.stop(t + D + 0.08)
      partial(c, o, t, f * 2, v * 0.06, 0.003, D * 0.5, 'triangle')
      if (d > 0.3) partial(c, o, t + 0.01, f, v * 0.18, 0.004, d * 0.9)
    },
  },
  tick: {
    reg: 1,
    tone: 1.1,
    note(c, o, t, f, v, d) {
      const D = Math.min(0.05, Math.max(0.012, d * 0.3))
      partial(c, o, t, f * 2, v * 0.35, 0.0008, D)
      nz(c, o, t, { type: 'bandpass', f: Math.min(9000, f * 3), q: 5, amp: v * 0.25, d: 0.005 })
      if (d > 0.2) partial(c, o, t, f, v * 0.2, 0.003, d * 0.7)
    },
  },
}

const FX = {
  whoosh(c, o, t, len, dir, v, fam) {
    const lo = 500 * fam.tone
    const hi = 2600 * fam.tone
    nz(c, o, t, { f: dir === 'up' ? lo : hi, f2: dir === 'up' ? hi : lo, q: 1.1, amp: v * 0.5, a: len * 0.4, d: len * 0.6 })
  },
  thump(c, o, t, f, v) {
    partial(c, o, t, f * 0.55, v * 0.7, 0.002, 0.16, 'sine', f * 1.6)
    nz(c, o, t, { type: 'lowpass', f: 500, amp: v * 0.25, d: 0.04 })
  },
  crack(c, o, t, v, bright, fam) {
    const b = bright * fam.tone
    nz(c, o, t, { type: 'highpass', f: 1500 * b, amp: v * 0.6, a: 0.0005, d: 0.03 })
    nz(c, o, t, { f: 3200 * b, q: 2, amp: v * 0.4, a: 0.0005, d: 0.07 })
  },
  tok(c, o, t, v, f) {
    nz(c, o, t, { f, q: 9, amp: v * 0.9, a: 0.0005, d: 0.035 })
    partial(c, o, t, f * 0.5, v * 0.25, 0.001, 0.025)
  },
  crumble(c, o, t, n, len, v) {
    for (let i = 0; i < n; i += 1) {
      const dt = Math.pow(Math.random(), 1.6) * len
      nz(c, o, t + dt, {
        f: 1800 + Math.random() * 4000,
        q: 7,
        amp: v * (1 - dt / len) * (0.5 + Math.random() * 0.5),
        a: 0.0005,
        d: 0.012 + Math.random() * 0.02,
      })
    }
  },
  paper(c, o, t, dir, v, fam) {
    const [a, b] = dir === 'back' ? [3600, 1400] : [1400, 3600]
    nz(c, o, t, { f: a * fam.tone, f2: b * fam.tone, q: 0.9, amp: v * 0.45, a: 0.02, d: 0.09 })
    nz(c, o, t + 0.07, { type: 'highpass', f: 4500, amp: v * 0.2, a: 0.002, d: 0.03 })
  },
  click(c, o, t, v, fam) {
    nz(c, o, t, { f: 4000 * fam.tone, q: 3, amp: v * 0.3, a: 0.0005, d: 0.004 })
  },
}

function makeP(c, o, t0, fam) {
  const T = (ms) => t0 + ms / 1000
  const P = {
    n(deg, ms, vel = 0.5, dur = 0.15) {
      fam.note(c, o, T(ms), hz(deg) * fam.reg, vel, dur)
    },
    fx: {
      whoosh: (ms, len, dir, v) => FX.whoosh(c, o, T(ms), len / 1000, dir, v, fam),
      thump: (ms, f, v) => FX.thump(c, o, T(ms), f, v, fam),
      crack: (ms, v, bright = 1) => FX.crack(c, o, T(ms), v, bright, fam),
      tok: (ms, v, f = 900) => FX.tok(c, o, T(ms), v, f, fam),
      crumble: (ms, n, len, v) => FX.crumble(c, o, T(ms), n, len / 1000, v, fam),
      paper: (ms, dir, v) => FX.paper(c, o, T(ms), dir, v, fam),
      click: (ms, v) => FX.click(c, o, T(ms), v, fam),
      shimmer: (ms, v) => [7, 8, 10].forEach((d, i) => fam.note(c, o, T(ms + i * 45), hz(d), v * (1 - i * 0.2), 0.5)),
    },
  }
  return P
}

/* ------------------------------------------------------------------ */
/* 混搭：五种音色按层级分工                                              */
/* 层级靠四件事拉开：音色、音区（木低 · 卡林巴中 · 玻璃高）、叠层数、空间感 */
/* ------------------------------------------------------------------ */

const LAYER = {
  /** L1 触感：只有一层，干声，最轻 */
  touch: (fam) => ({ layers: [{ fam }], dry: true }),
  /** L2 动作：一层，带一点房间 */
  act: (fam) => ({ layers: [{ fam }] }),
  /** L3 结果：卡林巴主旋律 + 玻璃在高音区点亮 */
  result: { layers: [{ fam: 'kalimba' }, { fam: 'glass', min: 2, v: 0.5 }] },
  /** L4 庆祝：温木托底 + 卡林巴 + 玻璃，三层铺满 */
  celebrate: { layers: [{ fam: 'marimba', max: 0, v: 0.7 }, { fam: 'kalimba', v: 0.7 }, { fam: 'glass', min: 2, v: 0.6 }] },
}

const MIX = {
  // 界面与打字：极简，像按键本身
  'ui.tap': LAYER.touch('tick'), 'ui.tab': LAYER.touch('tick'), 'ui.on': LAYER.touch('tick'), 'ui.off': LAYER.touch('tick'),
  'rv.action': LAYER.touch('tick'), 'en.key': LAYER.touch('tick'), 'rv.page': LAYER.touch('tick'),
  // 刷题流的手感：果冻是刷题的招牌
  'qz.press': LAYER.touch('bubble'), 'qz.swipe': LAYER.touch('bubble'), 'qz.charge': LAYER.act('bubble'),
  // 进度、前进、答对：卡林巴
  'rv.landing': LAYER.touch('kalimba'), 'rv.reveal': LAYER.act('kalimba'), 'rv.deal': LAYER.act('kalimba'),
  'rv.grade': LAYER.act('kalimba'), 'en.correct': LAYER.act('kalimba'),
  // 实物、收起、出错、石块：温木
  'qz.protrude': LAYER.touch('marimba'), 'rv.fold': LAYER.act('marimba'), 'rv.remove': LAYER.act('marimba'),
  'rv.land': LAYER.act('marimba'), 'rv.close': LAYER.act('marimba'), 'rv.deny': LAYER.act('marimba'),
  'qz.wrong': LAYER.act('marimba'), 'en.wrong': LAYER.act('marimba'), 'qz.birth': LAYER.act('marimba'),
  'qz.harden': LAYER.act('marimba'),
  // 结果
  'rv.success': LAYER.result, 'rv.combo': LAYER.result, 'rv.branch': LAYER.result, 'en.sentence': LAYER.result,
  'qz.stoneclear': LAYER.result, 'qz.shatter1': LAYER.result, 'qz.shatter2': LAYER.result,
  // 庆祝
  'rv.allclear': LAYER.celebrate, 'rv.session': LAYER.celebrate, 'qz.burst': LAYER.celebrate,
  'qz.perfect': LAYER.celebrate, 'qz.shatter3': LAYER.celebrate,
}

/** 混搭的响度档比单一音色拉得更开，层级一耳朵就分得出。 */
const MIX_TARGET = { micro: -29, action: -22, result: -18, celebrate: -14 }

function makeMixP(c, o, t0, spec) {
  const base = FAM[spec.layers[0].fam]
  const top = FAM[spec.layers[spec.layers.length - 1].fam]
  const P = makeP(c, o, t0, base)
  P.n = (deg, ms, vel = 0.5, dur = 0.15) => {
    for (const L of spec.layers) {
      if (deg < (L.min ?? -99) || deg > (L.max ?? 99)) continue
      const F = FAM[L.fam]
      F.note(c, o, t0 + ms / 1000, hz(deg) * F.reg, vel * (L.v ?? 1), dur)
    }
  }
  P.fx.shimmer = (ms, v) => [7, 8, 10].forEach((d, i) => top.note(c, o, t0 + (ms + i * 45) / 1000, hz(d), v * (1 - i * 0.2), 0.5))
  return P
}

/* ------------------------------------------------------------------ */
/* 现在的声音：从 apps/web 源码忠实移植                                  */
/* ------------------------------------------------------------------ */

const CUR = (() => {
  const VOICES = ['crystal', 'wood', 'celesta']
  function peaks(gains, vol) {
    const raw = gains.map((g) => Math.max(0, g) * 4.8 * vol)
    const max = Math.max(0, ...raw)
    if (max <= 0) return raw
    const s = Math.max(1, (0.36 * vol) / max)
    return raw.map((v) => Math.min(0.9, v * s))
  }
  const reg = (v) => (v === 'wood' ? 0.42 : v === 'celesta' ? 0.8 : 1)
  const dec = (v, ms) => {
    const s = Math.max(0.04, ms / 1000)
    return v === 'wood' ? Math.min(0.12, s) : v === 'celesta' ? Math.min(0.72, s * 1.15) : Math.min(0.5, s)
  }
  function shaped(c, d, t, p, a, dc) {
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, p), t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dc)
    g.connect(d)
    return { g, rel: t + a + dc }
  }
  function so(c, d, t, type, f, p, a, dc) {
    const o = c.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(Math.max(40, f), t)
    const { g, rel } = shaped(c, d, t, p, a, dc)
    o.connect(g)
    o.start(t)
    o.stop(rel + 0.03)
    return o
  }
  function crystal(c, d, t, f, p, a, dc, color) {
    const car = c.createOscillator()
    car.type = 'sine'
    car.frequency.setValueAtTime(f, t)
    const { g, rel } = shaped(c, d, t, p, a, dc)
    const mod = c.createOscillator()
    const amt = c.createGain()
    mod.frequency.setValueAtTime(f * (color % 2 === 0 ? 2.02 : 3.01), t)
    amt.gain.setValueAtTime(f * 2.4, t)
    amt.gain.exponentialRampToValueAtTime(f * 0.08, t + Math.min(0.08, dc))
    mod.connect(amt)
    amt.connect(car.frequency)
    mod.start(t)
    mod.stop(rel + 0.03)
    car.connect(g)
    car.start(t)
    car.stop(rel + 0.03)
  }
  function wood(c, d, t, f, p, dc) {
    const body = Math.min(dc, 0.12)
    const fl = c.createBiquadFilter()
    fl.type = 'lowpass'
    fl.frequency.setValueAtTime(980, t)
    fl.connect(d)
    so(c, fl, t, 'triangle', f, p, 0.002, body)
    so(c, fl, t, 'sine', f * 3.9, p * 0.22, 0.002, Math.min(0.04, body))
    const len = Math.max(1, Math.floor(c.sampleRate * 0.03))
    const buf = c.createBuffer(1, len, c.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1
    const src = c.createBufferSource()
    src.buffer = buf
    const { g, rel } = shaped(c, fl, t, p * 0.45, 0.002, 0.02)
    src.connect(g)
    src.start(t)
    src.stop(rel + 0.02)
  }
  function celesta(c, d, t, f, p, a, dc) {
    const lead = so(c, d, t, 'sine', f, p, a, dc)
    so(c, d, t, 'sine', f * 1.006, p * 0.42, a, dc * 0.85)
    so(c, d, t, 'sine', f * 2.76, p * 0.2, 0.002, Math.min(0.08, dc))
    if (dc > 0.12) {
      const lfo = c.createOscillator()
      const amt = c.createGain()
      lfo.frequency.setValueAtTime(5.2, t + 0.08)
      amt.gain.setValueAtTime(0.0001, t)
      amt.gain.setValueAtTime(f * 0.008, t + 0.1)
      lfo.connect(amt)
      amt.connect(lead.frequency)
      lfo.start(t)
      lfo.stop(t + a + dc + 0.03)
    }
  }
  function voiced(c, d, voice, tone, peak, color, t) {
    if (!(peak > 0)) return
    const cents = ((color % 4) - 1) * 5
    const f = Math.max(48, tone.frequency * reg(voice) * 2 ** (cents / 1200))
    const dc = dec(voice, tone.durationMs)
    const a = Math.max(0.002, Math.min(0.01, (tone.attackMs ?? 4) / 1000))
    if (voice === 'wood') wood(c, d, t, f, peak, dc)
    else if (voice === 'celesta') celesta(c, d, t, f, peak, a, dc)
    else crystal(c, d, t, f, peak, a, dc, color)
  }
  /** 应用默认「三种音色随机混用」，每次动作抽一种。 */
  function tones(c, d, t0, list, vol = 1) {
    const v = VOICES[Math.floor(Math.random() * 3)]
    const pk = peaks(list.map((x) => x.gain), vol)
    list.forEach((tn, i) => voiced(c, d, v, tn, pk[i], i, t0 + tn.offsetMs / 1000))
  }
  function bell(freq = 1318.5, scale = 1, off = 0, ds = 1) {
    return [
      { frequency: freq, durationMs: 380 * ds, gain: 0.076 * scale, offsetMs: off, attackMs: 4 },
      { frequency: freq * 2.4, durationMs: 380 * 0.52 * ds, gain: 0.076 * 0.15 * scale, offsetMs: off, attackMs: 4 },
    ]
  }
  function pops(role, count = 1, grade = 4, step = 0) {
    const G = 1318.5
    if (role === 'deny') return bell(G * 0.5, 0.52, 0, 0.7)
    if (role === 'close') return bell(G * 4 / 3, 0.65, 0, 1.7)
    if (role === 'grade') return bell(G * [1, 9 / 8, 5 / 4, 4 / 3][grade - 1], 0.82, 0, 1.1)
    const total = Math.min(40, Math.max(1, Math.round(count)))
    const tr = 2 ** (Math.max(0, step - 1) * 2 / 12)
    const down = role === 'fold' || role === 'remove' || role === 'unlink'
    const out = []
    let off = 0
    for (let i = 0; i < total; i += 1) {
      if (i > 0) off += i < 5 ? 82 : 38
      const scale = i < 5 ? 1 - i * 0.08 : Math.max(0.18, 0.57 - (i - 5) * 0.055)
      const semis = [0, 0, 2, 0, 4][i % 5] * (down ? -1 : 1)
      out.push(...bell(G * tr * (down ? 0.9 : 1) * 2 ** (semis / 12), scale, off, i < 5 ? 1 : 0.65))
    }
    return out
  }
  const result = () => [...bell(1318.5, 0.65, 0, 1.7), ...bell(1760, 0.53, 120, 1.9)]
  const action = () => bell(1318.5 * 0.67, 0.24, 0, 0.27)
  const ui = (notes) => notes.map((n) => ({ ...n, attackMs: 3 }))
  const FIRE = {
    branch: [
      { frequency: 620, durationMs: 120, gain: 0.022, offsetMs: 0 },
      { frequency: 930, durationMs: 144, gain: 0.017, offsetMs: 52 },
      { frequency: 1240, durationMs: 180, gain: 0.012, offsetMs: 120 },
    ],
    all: [
      { frequency: 560, durationMs: 130, gain: 0.024, offsetMs: 0 },
      { frequency: 840, durationMs: 156, gain: 0.02, offsetMs: 48 },
      { frequency: 1120, durationMs: 210, gain: 0.014, offsetMs: 118 },
      { frequency: 1480, durationMs: 240, gain: 0.01, offsetMs: 182 },
    ],
    session: [
      { frequency: 520, durationMs: 148, gain: 0.026, offsetMs: 0 },
      { frequency: 784, durationMs: 182, gain: 0.022, offsetMs: 54 },
      { frequency: 1046, durationMs: 236, gain: 0.018, offsetMs: 122 },
      { frequency: 1396, durationMs: 280, gain: 0.012, offsetMs: 206 },
    ],
  }
  function swipe(c, d, t, dur, from, to, q, gain) {
    const src = c.createBufferSource()
    src.buffer = noiseBuffer(c)
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.Q.value = q
    const atk = t + Math.min(0.012, Math.max(0.004, dur * 0.2))
    const rel = Math.max(t + dur, atk + 0.008)
    band.frequency.setValueAtTime(from, t)
    band.frequency.exponentialRampToValueAtTime(to, rel)
    const env = c.createGain()
    env.gain.setValueAtTime(0.0001, t)
    env.gain.linearRampToValueAtTime(gain, atk)
    env.gain.exponentialRampToValueAtTime(0.0001, rel)
    src.connect(band)
    band.connect(env)
    env.connect(d)
    src.start(t, Math.random() * 0.04)
    src.stop(rel + 0.02)
  }
  function pageTurn(c, d, t) {
    const v = VOICES[Math.floor(Math.random() * 3)]
    const band = v === 'wood' ? [720, 280] : v === 'celesta' ? [1600, 640] : [3200, 1400]
    voiced(c, d, v, { frequency: v === 'wood' ? 220 : v === 'celesta' ? 880 : 1568, durationMs: 90 }, peaks([0.08], 1)[0], 0, t)
    swipe(c, d, t, 0.11, band[0], band[1], 0.9, 0.28)
    swipe(c, d, t + 0.075, 0.03, band[0] * 1.15, Math.max(180, band[1]), 2.4, 0.14)
  }

  /* 刷题流：真实采样 */
  const sampleCache = new WeakMap()
  async function ensureSamples(c) {
    if (sampleCache.has(c)) return sampleCache.get(c).ready
    const map = new Map()
    const ready = Promise.all(
      Object.entries(window.CURRENT_SAMPLES || {}).map(async ([name, uri]) => {
        try {
          const res = await fetch(uri)
          const buf = await c.decodeAudioData(await res.arrayBuffer())
          map.set(name, buf)
        } catch {
          /* 缺失就静音 */
        }
      }),
    )
    sampleCache.set(c, { map, ready })
    return ready
  }
  function sample(c, d, t, name, { rate = 1, gain = 1, delay = 0 } = {}) {
    const buf = sampleCache.get(c)?.map.get(name)
    if (!buf) return
    const src = c.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = rate
    const g = c.createGain()
    g.gain.value = 0.9 * gain
    src.connect(g)
    g.connect(d)
    src.start(t + delay)
  }
  const ladderRate = (step) => 2 ** ([0, 2, 4, 7, 9, 12, 14][Math.max(0, Math.min(6, step - 1))] / 12)
  function shatter(c, d, t, tier) {
    const hits = Math.max(1, Math.min(3, tier))
    const crackMs = 140 + (hits - 1) * 150
    for (let h = 0; h < hits; h += 1) {
      sample(c, d, t, 'stone_tok', { rate: 0.9 + h * 0.12, gain: 0.55 + h * 0.15, delay: (h / hits) * crackMs / 1000 })
    }
    sample(c, d, t, tier >= 3 ? 'shatter_r3' : tier === 2 ? 'shatter_r2' : 'shatter_r1', { delay: crackMs / 1000, rate: 0.97 + Math.random() * 0.06 })
  }

  /* 英语打字：同一份分层 WAV 算法 */
  const enCache = new WeakMap()
  function enBuffer(c, key, layers) {
    let m = enCache.get(c)
    if (!m) enCache.set(c, (m = new Map()))
    if (m.has(key)) return m.get(key)
    const sr = c.sampleRate
    const totalMs = Math.max(1, ...layers.map((l) => (l.startMs || 0) + l.durationMs))
    const total = Math.max(1, Math.round((sr * totalMs) / 1000))
    const buf = c.createBuffer(1, total, sr)
    const out = buf.getChannelData(0)
    for (const l of layers) {
      const s0 = Math.round(((l.startMs || 0) * sr) / 1000)
      const n = Math.max(1, Math.round((l.durationMs * sr) / 1000))
      const decay = Math.max(0.004, (l.decayMs ?? l.durationMs * 0.7) / 1000)
      for (let i = 0; i < n && s0 + i < total; i += 1) {
        const time = i / sr
        const ph = 2 * Math.PI * l.frequency * time
        let w = Math.sin(ph)
        if (l.type === 'square') w = w >= 0 ? 1 : -1
        else if (l.type === 'triangle') w = (2 / Math.PI) * Math.asin(Math.sin(ph))
        const atk = Math.min(1, i / Math.max(1, sr * 0.003))
        const dk = Math.exp(-time / decay)
        const tail = Math.min(1, (n - i) / Math.max(1, sr * 0.008))
        out[s0 + i] += w * l.gain * atk * dk * tail
      }
    }
    for (let i = 0; i < total; i += 1) out[i] = Math.max(-1, Math.min(1, out[i]))
    m.set(key, buf)
    return buf
  }
  function enPlay(c, d, t, key, layers) {
    const src = c.createBufferSource()
    src.buffer = enBuffer(c, key, layers)
    src.connect(d)
    src.start(t)
  }
  const EN = {
    key: (p) => [
      { durationMs: 13, frequency: 1820 * p, gain: 0.09, type: 'sine', decayMs: 7 },
      { startMs: 1, durationMs: 32, frequency: 690 * p, gain: 0.125, type: 'triangle', decayMs: 20 },
      { startMs: 2, durationMs: 44, frequency: 315 * p, gain: 0.07, type: 'triangle', decayMs: 30 },
    ],
    correct: [
      { durationMs: 58, frequency: 880, gain: 0.11, type: 'sine', decayMs: 34 },
      { startMs: 3, durationMs: 115, frequency: 1320, gain: 0.065, type: 'triangle', decayMs: 62 },
    ],
    wrong: [
      { durationMs: 165, frequency: 150, gain: 0.22, type: 'triangle', decayMs: 82 },
      { durationMs: 225, frequency: 94, gain: 0.15, type: 'sine', decayMs: 120 },
      { startMs: 8, durationMs: 90, frequency: 208, gain: 0.075, type: 'square', decayMs: 45 },
    ],
    chime: [
      { durationMs: 210, frequency: 660, gain: 0.1, type: 'triangle', decayMs: 190 },
      { startMs: 105, durationMs: 235, frequency: 880, gain: 0.09, type: 'triangle', decayMs: 215 },
      { startMs: 200, durationMs: 300, frequency: 1320, gain: 0.065, type: 'sine', decayMs: 280 },
    ],
  }

  return { tones, bell, pops, result, action, ui, FIRE, pageTurn, ensureSamples, sample, ladderRate, shatter, enPlay, EN }
})()

/* ------------------------------------------------------------------ */
/* 声音清单：每一格 = 应用里一个真实时刻                                  */
/* tier 决定新方案的响度档：micro 最轻，celebrate 最响                    */
/* ------------------------------------------------------------------ */

const KEY_TIMES = [0, 140, 260, 420, 530, 690]

function shatterRecipe(tier) {
  return (P) => {
    const hits = Math.max(1, Math.min(3, tier))
    const crack = 140 + (hits - 1) * 150
    for (let h = 0; h < hits; h += 1) P.fx.tok((h / hits) * crack, 0.4 + h * 0.15, 900 + h * 200)
    P.fx.crack(crack, 0.8 + tier * 0.1, 1)
    P.fx.thump(crack, 140 - tier * 15, 0.6 + 0.1 * tier)
    P.fx.crumble(crack + 20, 6 + tier * 3, 300 + tier * 80, 0.35)
    const relief = tier >= 3 ? [-5, 0, 2, 3, 5] : tier === 2 ? [0, 2, 3] : [0, 3]
    relief.forEach((d, i) => P.n(d, crack + 90 + i * 55, 0.45, 0.5))
  }
}

function burstRecipe(P) {
  ;[-2, -1, 0].forEach((d, i) => P.n(d, i * 40, 0.35 + i * 0.1, 0.05))
  P.fx.thump(130, 110, 0.6)
  P.fx.whoosh(120, 260, 'up', 0.3)
  ;[-5, -2, 0, 2].forEach((d, i) => P.n(d, 130 + i * 26, 0.55, 0.6))
}

const SECTIONS = [
  ['ui', '全局界面'],
  ['rv', '导图与复习'],
  ['qz', '刷题流'],
  ['en', '英语打字'],
]

const SLOTS = [
  /* 全局界面 —— uiSoundSynth.ts */
  { sec: 'ui', id: 'ui.tap', name: '按钮', tier: 'micro',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.ui([{ frequency: 620, durationMs: 90, gain: 0.16, offsetMs: 0 }]), 0.8),
    rec: (P) => P.n(3, 0, 0.6, 0.07) },
  { sec: 'ui', id: 'ui.tab', name: '切换标签 / 选项', tier: 'micro',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.ui([{ frequency: 740, durationMs: 70, gain: 0.12, offsetMs: 0 }]), 0.8),
    rec: (P) => P.n(4, 0, 0.5, 0.05) },
  { sec: 'ui', id: 'ui.on', name: '打开开关', tier: 'micro',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.ui([
      { frequency: 620, durationMs: 80, gain: 0.14, offsetMs: 0 },
      { frequency: 930, durationMs: 90, gain: 0.14, offsetMs: 45 }]), 0.8),
    rec: (P) => { P.n(0, 0, 0.5, 0.06); P.n(3, 55, 0.6, 0.09) } },
  { sec: 'ui', id: 'ui.off', name: '关闭开关', tier: 'micro',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.ui([
      { frequency: 780, durationMs: 80, gain: 0.14, offsetMs: 0 },
      { frequency: 520, durationMs: 90, gain: 0.14, offsetMs: 45 }]), 0.8),
    rec: (P) => { P.n(3, 0, 0.5, 0.06); P.n(0, 55, 0.5, 0.09) } },

  /* 导图与复习 —— toneProfiles.ts / layeredPops.ts / webAudioFeedback.ts */
  { sec: 'rv', id: 'rv.action', name: '小操作：选中、聚焦、导航', tier: 'micro',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.action()),
    rec: (P) => P.n(2, 0, 0.5, 0.12) },
  { sec: 'rv', id: 'rv.success', name: '保存成功', tier: 'result',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.result()),
    rec: (P) => { P.n(0, 0, 0.6, 0.35); P.n(2, 70, 0.6, 0.35); P.n(3, 140, 0.7, 0.6) } },
  { sec: 'rv', id: 'rv.deny', name: '出错 / 拒绝', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('deny')),
    rec: (P) => { P.n(-2, 0, 0.6, 0.22); P.n(-4, 90, 0.5, 0.3) } },
  { sec: 'rv', id: 'rv.reveal', name: '翻开 5 张卡片', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('reveal', 5)),
    rec: (P) => [0, 1, 2, 3, 4].forEach((d, i) => P.n(d, i * 75, 0.6 - i * 0.05, 0.2)) },
  { sec: 'rv', id: 'rv.deal', name: '展开分支 / 新建节点', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('deal')),
    rec: (P) => { P.n(1, 0, 0.5, 0.1); P.n(3, 50, 0.6, 0.18) } },
  { sec: 'rv', id: 'rv.fold', name: '收起分支', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('fold', 3)),
    rec: (P) => { P.n(3, 0, 0.5, 0.1); P.n(1, 50, 0.5, 0.14); P.n(-1, 100, 0.4, 0.16) } },
  { sec: 'rv', id: 'rv.remove', name: '删除卡片', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('remove')),
    rec: (P) => { P.fx.whoosh(0, 120, 'down', 0.35); P.n(0, 20, 0.5, 0.1); P.n(-3, 80, 0.45, 0.16) } },
  { sec: 'rv', id: 'rv.land', name: '拖放落位', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('land')),
    rec: (P) => { P.fx.thump(0, 180, 0.4); P.n(0, 8, 0.5, 0.16) } },
  { sec: 'rv', id: 'rv.close', name: '关闭面板', tier: 'action',
    cur: (c, d, t) => CUR.tones(c, d, t, CUR.pops('close')),
    rec: (P) => { P.n(3, 0, 0.45, 0.08); P.n(-2, 45, 0.4, 0.14) } },
  { sec: 'rv', id: 'rv.grade', name: '评分：忘记 → 困难 → 良好 → 简单', tier: 'action',
    cur: (c, d, t) => [1, 2, 3, 4].forEach((g, i) => CUR.tones(c, d, t + i * 0.48, CUR.pops('grade', 1, g))),
    rec: (P) => [-2, 0, 2, 4].forEach((d, i) => { P.n(d, i * 480, 0.6, 0.25); if (i === 3) P.n(d + 5, i * 480 + 60, 0.35, 0.3) }) },
  { sec: 'rv', id: 'rv.combo', name: '连击 3 → 5 → 8 → 13', tier: 'result',
    cur: (c, d, t) => [523, 659, 784, 1047].forEach((f, i) => {
      const k = f / 523
      CUR.tones(c, d, t + i * 0.56, [...CUR.bell(1318.5 * k, 0.65, 0, 1.7), ...CUR.bell(1760 * k, 0.53, 120, 1.9)])
    }),
    rec: (P) => [0, 2, 3, 5].forEach((b, i) => {
      for (let k = 0; k <= i + 1; k += 1) P.n(b + k, i * 560 + k * 55, 0.55, 0.3)
    }) },
  { sec: 'rv', id: 'rv.landing', name: '粒子落入进度条（连击递增）', tier: 'micro',
    cur: (c, d, t) => { for (let i = 0; i < 8; i += 1) CUR.tones(c, d, t + i * 0.13, CUR.bell(1318.5 * 2 ** (i / 12), 0.45, 0, 0.8)) },
    rec: (P) => { for (let i = 0; i < 8; i += 1) P.n(i, i * 130, 0.45, 0.12) } },
  { sec: 'rv', id: 'rv.page', name: '翻页', tier: 'action',
    cur: (c, d, t) => CUR.pageTurn(c, d, t),
    rec: (P) => { P.fx.paper(0, 'fwd', 0.6); P.n(4, 70, 0.2, 0.05) } },
  { sec: 'rv', id: 'rv.branch', name: '清空一个分支', tier: 'result',
    cur: (c, d, t) => { CUR.tones(c, d, t, CUR.result()); CUR.tones(c, d, t, CUR.FIRE.branch) },
    rec: (P) => { [0, 2, 3, 5].forEach((d, i) => P.n(d, i * 65, 0.6, 0.4)); P.fx.shimmer(260, 0.3) } },
  { sec: 'rv', id: 'rv.allclear', name: '全部清空', tier: 'celebrate',
    cur: (c, d, t) => { CUR.tones(c, d, t, CUR.result()); CUR.tones(c, d, t, CUR.FIRE.all) },
    rec: (P) => {
      ;[0, 2, 3, 5, 7].forEach((d, i) => P.n(d, i * 60, 0.55, 0.3))
      ;[-5, 0, 2, 3].forEach((d) => P.n(d, 330, 0.5, 0.9))
    } },
  { sec: 'rv', id: 'rv.session', name: '完成本轮复习', tier: 'celebrate',
    cur: (c, d, t) => { CUR.tones(c, d, t, CUR.result()); CUR.tones(c, d, t, CUR.FIRE.session) },
    rec: (P) => {
      ;[-5, -3, -2, 0].forEach((d, i) => P.n(d, i * 110, 0.5, 0.25))
      ;[-5, -2, 0, 2, 5].forEach((d, i) => P.n(d, 480 + i * 12, 0.5, 1.2))
      P.fx.shimmer(560, 0.3)
    } },

  /* 刷题流 —— pwaQuizJellyAudio.ts + 果冻采样 */
  { sec: 'qz', id: 'qz.press', name: '按下选项', tier: 'micro',
    cur: (c, d, t) => CUR.sample(c, d, t, 'press', { gain: 0.8 }),
    rec: (P) => { P.fx.thump(0, 150, 0.25); P.n(-5, 0, 0.35, 0.05) } },
  { sec: 'qz', id: 'qz.swipe', name: '滑到下一题', tier: 'micro',
    cur: (c, d, t) => CUR.sample(c, d, t, 'swipe'),
    rec: (P) => { P.fx.whoosh(0, 110, 'up', 0.4); P.n(3, 60, 0.25, 0.05) } },
  { sec: 'qz', id: 'qz.charge', name: '答对充能 1 → 6 格', tier: 'action',
    cur: (c, d, t) => {
      for (let s = 1; s <= 6; s += 1) {
        const at = t + (s - 1) * 0.38
        CUR.sample(c, d, at, 'plop', { rate: CUR.ladderRate(s) })
        if (s === 5) CUR.sample(c, d, at, 'plop', { rate: CUR.ladderRate(s) * 1.5, gain: 0.32, delay: 0.07 })
      }
    },
    rec: (P) => { for (let i = 0; i < 6; i += 1) { const t = i * 380; P.n(-5 + i, t, 0.5 + i * 0.05, 0.18); if (i === 4) P.n(-2 + i, t + 70, 0.25, 0.25) } } },
  { sec: 'qz', id: 'qz.wrong', name: '答错', tier: 'action',
    cur: (c, d, t) => CUR.sample(c, d, t, 'thud'),
    rec: (P) => { P.fx.thump(0, 130, 0.55); P.n(-8, 10, 0.3, 0.08) } },
  { sec: 'qz', id: 'qz.burst', name: '充满爆发', tier: 'celebrate',
    cur: (c, d, t) => CUR.sample(c, d, t, 'burst'),
    rec: burstRecipe },
  { sec: 'qz', id: 'qz.perfect', name: '全对爆发', tier: 'celebrate',
    cur: (c, d, t) => CUR.sample(c, d, t, 'burst_perfect'),
    rec: (P) => { burstRecipe(P); [5, 7, 8].forEach((d, i) => P.n(d, 220 + i * 55, 0.4, 0.6)); P.fx.shimmer(400, 0.25) } },
  { sec: 'qz', id: 'qz.birth', name: '答错生成石块', tier: 'action',
    cur: (c, d, t) => CUR.sample(c, d, t, 'stone_birth'),
    rec: (P) => { P.fx.thump(0, 120, 0.6); P.fx.crack(10, 0.25, 0.6) } },
  { sec: 'qz', id: 'qz.protrude', name: '石块探出', tier: 'micro',
    cur: (c, d, t) => CUR.sample(c, d, t, 'stone_tok', { rate: 1.25, gain: 0.32 }),
    rec: (P) => P.fx.tok(0, 0.3, 1100) },
  { sec: 'qz', id: 'qz.harden', name: '再次答错，石块变硬', tier: 'action',
    cur: (c, d, t) => CUR.sample(c, d, t, 'stone_harden'),
    rec: (P) => { P.fx.thump(0, 95, 0.8); P.fx.tok(30, 0.5, 700); P.fx.crack(30, 0.35, 0.5) } },
  { sec: 'qz', id: 'qz.shatter1', name: '敲碎 R1 石块', tier: 'result',
    cur: (c, d, t) => CUR.shatter(c, d, t, 1), rec: shatterRecipe(1) },
  { sec: 'qz', id: 'qz.shatter2', name: '敲碎 R2 石块', tier: 'result',
    cur: (c, d, t) => CUR.shatter(c, d, t, 2), rec: shatterRecipe(2) },
  { sec: 'qz', id: 'qz.shatter3', name: '敲碎 R3 石块', tier: 'celebrate',
    cur: (c, d, t) => CUR.shatter(c, d, t, 3), rec: shatterRecipe(3) },
  { sec: 'qz', id: 'qz.stoneclear', name: '石块全部清空', tier: 'result',
    cur: (c, d, t) => CUR.sample(c, d, t, 'all_clear', { delay: 0.2 }),
    rec: (P) => { P.n(0, 200, 0.5, 0.6); P.n(3, 310, 0.5, 0.7); P.n(5, 430, 0.45, 0.9); P.fx.shimmer(500, 0.25) } },

  /* 英语打字 —— useEnglishTypingFeedbackSounds.ts */
  { sec: 'en', id: 'en.key', name: '打字按键', tier: 'micro',
    cur: (c, d, t) => KEY_TIMES.forEach((ms, i) => {
      const p = [1, 1.035, 0.972, 1.016][i % 4]
      CUR.enPlay(c, d, t + ms / 1000, 'key' + (i % 4), CUR.EN.key(p))
    }),
    rec: (P) => KEY_TIMES.forEach((ms, i) => { P.n([3, 4, 3, 2, 4, 3][i], ms, 0.35 + ((i * 37) % 10) / 50, 0.03); P.fx.click(ms, 0.3) }) },
  { sec: 'en', id: 'en.correct', name: '单词正确', tier: 'action',
    cur: (c, d, t) => CUR.enPlay(c, d, t, 'correct', CUR.EN.correct),
    rec: (P) => { P.n(3, 0, 0.5, 0.1); P.n(5, 50, 0.55, 0.16) } },
  { sec: 'en', id: 'en.wrong', name: '单词错误', tier: 'action',
    cur: (c, d, t) => CUR.enPlay(c, d, t, 'wrong', CUR.EN.wrong),
    rec: (P) => { P.n(-2, 0, 0.5, 0.14); P.n(-4, 70, 0.45, 0.2) } },
  { sec: 'en', id: 'en.sentence', name: '整句完成', tier: 'result',
    cur: (c, d, t) => CUR.enPlay(c, d, t, 'chime', CUR.EN.chime),
    rec: (P) => [0, 2, 3, 5].forEach((d, i) => P.n(d, i * 85, 0.6, 0.4)) },
]

const FAMS = [
  ['mix', '混搭'],
  ['glass', '晶透'],
  ['kalimba', '卡林巴'],
  ['marimba', '温木'],
  ['bubble', '果冻'],
  ['tick', '极简'],
]

/** 新方案按档位对齐「最响 50ms」的响度（dBFS）。 */
const TIER_TARGET = { micro: -27, action: -22, result: -19, celebrate: -16 }

/* ------------------------------------------------------------------ */
/* 播放与测量                                                          */
/* ------------------------------------------------------------------ */

const state = { volume: 0.8, phone: false }
let AC = null
let liveBus = null
let lastPlay = null
const norm = new Map()
const metrics = new Map()

function buildBus(c, { phone, live }) {
  const out = c.createGain()
  out.gain.value = live ? state.volume : 1
  const sum = c.createGain()
  let node = sum
  if (phone) {
    const hp = c.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 380
    hp.Q.value = 0.8
    const pk = c.createBiquadFilter()
    pk.type = 'peaking'
    pk.frequency.value = 2800
    pk.gain.value = 4
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 8000
    node.connect(hp)
    hp.connect(pk)
    pk.connect(lp)
    node = lp
  }
  if (live) {
    const comp = c.createDynamicsCompressor()
    comp.threshold.value = -3
    comp.knee.value = 4
    comp.ratio.value = 3
    comp.attack.value = 0.002
    comp.release.value = 0.1
    node.connect(comp)
    node = comp
  }
  node.connect(out)
  out.connect(c.destination)
  const input = c.createGain()
  input.connect(sum)
  const send = c.createGain()
  send.gain.value = 0.16
  const conv = c.createConvolver()
  conv.buffer = makeIR(c)
  input.connect(send)
  send.connect(conv)
  conv.connect(sum)
  return { input, plain: sum, out }
}

function renderInto(c, bus, slot, fam, t0) {
  if (fam === 'cur') {
    slot.cur(c, bus.plain, t0)
    return
  }
  const g = c.createGain()
  g.gain.value = norm.get(slot.id + '|' + fam) ?? 1
  if (fam === 'mix') {
    const spec = MIX[slot.id]
    g.connect(spec.dry ? bus.plain : bus.input)
    slot.rec(makeMixP(c, g, t0, spec))
    return
  }
  g.connect(bus.input)
  slot.rec(makeP(c, g, t0, FAM[fam]))
}

function ensureLive() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)()
    liveBus = buildBus(AC, { phone: state.phone, live: true })
    void CUR.ensureSamples(AC)
  }
  if (AC.state !== 'running') void AC.resume()
  return AC
}

function rebuildLive() {
  if (!AC) return
  try { liveBus.out.disconnect() } catch { /* noop */ }
  liveBus = buildBus(AC, { phone: state.phone, live: true })
}

async function play(slot, fam, { cut = true } = {}) {
  const c = ensureLive()
  if (fam === 'cur') await CUR.ensureSamples(c)
  if (fam !== 'cur' && !norm.has(slot.id + '|' + fam)) await measure(slot, fam)
  const pin = c.createGain()
  const pplain = c.createGain()
  pin.connect(liveBus.input)
  pplain.connect(liveBus.plain)
  if (cut && lastPlay) {
    const now = c.currentTime
    for (const g of lastPlay) {
      g.gain.setValueAtTime(g.gain.value, now)
      g.gain.linearRampToValueAtTime(0, now + 0.05)
    }
  }
  lastPlay = [pin, pplain]
  renderInto(c, { input: pin, plain: pplain }, slot, fam, c.currentTime + 0.03)
  return metrics.get(slot.id + '|' + fam)?.dur ?? 1.2
}

const MEASURE_SR = 32000
async function measure(slot, fam) {
  const key = slot.id + '|' + fam
  if (metrics.has(key)) return metrics.get(key)
  const len = 3.6
  const oc = new OfflineAudioContext(1, Math.floor(MEASURE_SR * len), MEASURE_SR)
  if (fam === 'cur') await CUR.ensureSamples(oc)
  const bus = buildBus(oc, { phone: false, live: false })
  const saved = norm.get(key)
  norm.set(key, 1)
  renderInto(oc, bus, slot, fam, 0.01)
  if (saved !== undefined) norm.set(key, saved)
  else norm.delete(key)
  const buf = await oc.startRendering()
  const d = buf.getChannelData(0)
  let peak = 0
  let last = 0
  for (let i = 0; i < d.length; i += 1) {
    const a = Math.abs(d[i])
    if (a > peak) peak = a
    if (a > 0.001) last = i
  }
  const win = Math.floor(MEASURE_SR * 0.05)
  const hop = Math.floor(MEASURE_SR * 0.01)
  let maxMs = 0
  for (let s = 0; s + win < d.length; s += hop) {
    let sum = 0
    for (let i = s; i < s + win; i += 1) sum += d[i] * d[i]
    if (sum > maxMs) maxMs = sum
  }
  const loud = maxMs > 0 ? 10 * Math.log10(maxMs / win) : -99
  const m = { loud, dur: last / MEASURE_SR }
  if (fam !== 'cur') {
    const target = (fam === 'mix' ? MIX_TARGET : TIER_TARGET)[slot.tier]
    const k = 10 ** ((target - loud) / 20)
    norm.set(key, Math.max(0.2, Math.min(5, k)))
    m.loud = target
  }
  metrics.set(key, m)
  updateMeta(slot.id, fam)
  return m
}

/* ------------------------------------------------------------------ */
/* 选择 / 导出                                                          */
/* ------------------------------------------------------------------ */

const STORE = 'memory-anki-sfx-audition-v1'
const picks = (() => {
  try { return JSON.parse(localStorage.getItem(STORE) || '{}') } catch { return {} }
})()
function savePicks() {
  try { localStorage.setItem(STORE, JSON.stringify(picks)) } catch { /* 私密模式 */ }
  refreshPicks()
}

function exportText() {
  const famName = Object.fromEntries(FAMS)
  const lines = [`Memory Anki 音效选择（${Object.keys(picks).length}/${SLOTS.length}）`]
  for (const [sec, title] of SECTIONS) {
    lines.push('', `【${title}】`)
    for (const s of SLOTS.filter((x) => x.sec === sec)) lines.push(`${s.name}：${famName[picks[s.id]] ?? '未选'}`)
  }
  lines.push('', 'JSON:', JSON.stringify(picks))
  return lines.join('\n')
}

/* ------------------------------------------------------------------ */
/* 界面                                                                */
/* ------------------------------------------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel)

function cardEl(slot, fam, label) {
  const el = document.createElement('div')
  el.className = 'card'
  el.dataset.slot = slot.id
  el.dataset.fam = fam
  el.innerHTML = `<button class="play" type="button"><span class="ico">▶</span>${label}</button><span class="meta"></span><button class="pick" type="button">选用</button>`
  if (fam === 'mix') {
    const names = Object.fromEntries(FAMS)
    const tag = document.createElement('span')
    tag.className = 'layer'
    tag.textContent = `${TIER_NAME[slot.tier]} · ${MIX[slot.id].layers.map((l) => names[l.fam]).join('+')}`
    el.insertBefore(tag, $('.meta', el))
  }
  return el
}

const TIER_NAME = { micro: 'L1 触感', action: 'L2 动作', result: 'L3 结果', celebrate: 'L4 庆祝' }
const LADDER_DEMO = ['ui.tap', 'rv.deal', 'rv.success', 'rv.allclear']

function updateMeta(slotId, fam) {
  const m = metrics.get(slotId + '|' + fam)
  const el = document.querySelector(`.card[data-slot="${slotId}"][data-fam="${fam}"] .meta`)
  if (!m || !el) return
  el.textContent = `${m.dur.toFixed(2)}s · ${Math.round(m.loud)}dB`
}

function refreshPicks() {
  document.querySelectorAll('.card').forEach((el) => {
    const on = picks[el.dataset.slot] === el.dataset.fam
    el.classList.toggle('picked', on)
    $('.pick', el).textContent = on ? '已选' : '选用'
  })
  $('#count').textContent = `${Object.keys(picks).length}/${SLOTS.length}`
}

function flash(el, sec) {
  el.classList.add('playing')
  clearTimeout(el._t)
  el._t = setTimeout(() => el.classList.remove('playing'), Math.max(250, sec * 1000))
}

function build() {
  const main = $('#main')
  for (const [sec, title] of SECTIONS) {
    const s = document.createElement('section')
    s.innerHTML = `<header><h2>${title}</h2><button class="chain" type="button" data-sec="${sec}">▶ 连播我的选择</button></header>`
    for (const slot of SLOTS.filter((x) => x.sec === sec)) {
      const row = document.createElement('div')
      row.className = 'row'
      row.innerHTML = `<div class="name">${slot.name}</div>`
      const cards = document.createElement('div')
      cards.className = 'cards'
      for (const [fam, label] of FAMS) cards.appendChild(cardEl(slot, fam, label))
      row.appendChild(cards)
      s.appendChild(row)
    }
    main.appendChild(s)
  }

  const famBar = $('#fams')
  for (const [fam, label] of FAMS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.onclick = () => { SLOTS.forEach((s) => { picks[s.id] = fam }); savePicks() }
    famBar.appendChild(b)
  }

  main.addEventListener('click', async (e) => {
    const chain = e.target.closest('.chain')
    if (chain) {
      const list = SLOTS.filter((x) => x.sec === chain.dataset.sec)
      chain.disabled = true
      for (const slot of list) {
        const fam = picks[slot.id] ?? 'mix'
        const el = document.querySelector(`.card[data-slot="${slot.id}"][data-fam="${fam}"]`)
        const dur = await play(slot, fam, { cut: false })
        flash(el, dur)
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        await new Promise((r) => setTimeout(r, Math.min(2600, dur * 1000) + 450))
      }
      chain.disabled = false
      return
    }
    const card = e.target.closest('.card')
    if (!card) return
    const slot = SLOTS.find((s) => s.id === card.dataset.slot)
    if (e.target.closest('.pick')) {
      if (picks[slot.id] === card.dataset.fam) delete picks[slot.id]
      else picks[slot.id] = card.dataset.fam
      savePicks()
      return
    }
    const dur = await play(slot, card.dataset.fam)
    flash(card, dur)
  })

  $('#ladder').addEventListener('click', async (e) => {
    const btn = e.currentTarget
    btn.disabled = true
    for (const id of LADDER_DEMO) {
      const slot = SLOTS.find((s) => s.id === id)
      const el = document.querySelector(`.card[data-slot="${id}"][data-fam="mix"]`)
      const dur = await play(slot, 'mix', { cut: false })
      flash(el, dur)
      await new Promise((r) => setTimeout(r, Math.min(2000, dur * 1000) + 500))
    }
    btn.disabled = false
  })
  $('#vol').addEventListener('input', (e) => {
    state.volume = Number(e.target.value)
    if (liveBus) liveBus.out.gain.value = state.volume
  })
  $('#phone').addEventListener('change', (e) => {
    state.phone = e.target.checked
    rebuildLive()
  })
  $('#copy').addEventListener('click', async () => {
    const text = exportText()
    const btn = $('#copy')
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    btn.textContent = '已复制，发给我'
    setTimeout(() => { btn.textContent = '复制我的选择' }, 2200)
  })
  $('#clear').addEventListener('click', () => {
    for (const k of Object.keys(picks)) delete picks[k]
    savePicks()
  })

  refreshPicks()
  void measureAll()
}

async function measureAll() {
  for (const slot of SLOTS) {
    for (const [fam] of FAMS) {
      try { await measure(slot, fam) } catch { /* 单格失败不影响试听 */ }
    }
  }
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', build)
