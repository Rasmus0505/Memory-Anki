/**
 * 做题手感的画面特效：只用 Web Animations API + 一个全局 fixed 层，不依赖任何动画库。
 * 所有函数在「减少动态效果」下直接跳过（声音与震动照常）。
 */
import { prefersReducedMotion } from '@/shared/lib/prefersReducedMotion'

const LAYER_ID = 'qfeel-layer'

function layer(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  let el = document.getElementById(LAYER_ID)
  if (!el) {
    el = document.createElement('div')
    el.id = LAYER_ID
    el.className = 'qfeel-layer'
    el.setAttribute('aria-hidden', 'true')
    document.body.appendChild(el)
  }
  return el
}

function centerOf(target: Element | null | undefined): { x: number; y: number } | null {
  if (!target || typeof target.getBoundingClientRect !== 'function') return null
  const r = target.getBoundingClientRect()
  if (!r.width && !r.height) return null
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function canAnimate(el: HTMLElement): boolean {
  return typeof el.animate === 'function'
}

/** 给元素挂一次性的 CSS 动画类（qfeel-pop / qfeel-dent / qfeel-breathe / qfeel-squish）。 */
export function flourish(el: Element | null | undefined, kind: 'pop' | 'dent' | 'breathe' | 'squish') {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement) || prefersReducedMotion()) return
  const cls = `qfeel-${kind}`
  el.classList.remove(cls)
  void el.offsetWidth
  el.classList.add(cls)
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true })
}

// 粒子颜色全部取粘土色令牌（foundation.css），浅色页面里也一样。
const SPARK_COLORS = {
  ok: ['var(--color-qf-ok)', 'var(--color-qf-ok-ink)', 'var(--color-qf-amber)', 'var(--color-qf-ink-strong)'],
  gold: ['var(--color-qf-gold)', 'var(--color-qf-gold-bright)', 'var(--color-qf-gold-pale)', 'var(--color-qf-gold-ember)'],
  pick: ['var(--color-qf-sky)', 'var(--color-qf-sky-ink)', 'var(--color-qf-ink-strong)'],
} as const

/** 从元素中心迸出一圈泥粒。count 越大越热闹（连击越高越多）。 */
export function sparks(target: Element | null | undefined, tone: keyof typeof SPARK_COLORS = 'ok', count = 12) {
  if (prefersReducedMotion()) return
  const c = centerOf(target)
  const host = layer()
  if (!c || !host) return
  const colors = SPARK_COLORS[tone]
  const n = Math.max(4, Math.min(28, Math.round(count)))
  for (let i = 0; i < n; i += 1) {
    const dot = document.createElement('i')
    dot.className = 'qfeel-spark'
    const size = 5 + Math.random() * 6
    dot.style.width = `${size}px`
    dot.style.height = `${size}px`
    dot.style.left = `${c.x - size / 2}px`
    dot.style.top = `${c.y - size / 2}px`
    dot.style.background = colors[i % colors.length]!
    host.appendChild(dot)
    if (!canAnimate(dot)) {
      dot.remove()
      continue
    }
    const angle = (Math.PI * 2 * i) / n + Math.random() * 0.5
    const dist = 38 + Math.random() * 54
    const dx = Math.cos(angle) * dist
    const dy = Math.sin(angle) * dist - 10
    const anim = dot.animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.75}px, ${dy * 0.75}px) scale(1.1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy + 26}px) scale(0.3)`, opacity: 0 },
      ],
      { duration: 620 + Math.random() * 260, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
    )
    anim.onfinish = () => dot.remove()
  }
}

/** 在元素上方飘出一句短字（「+1」「连对 5」「快！」）。 */
export function floatText(target: Element | null | undefined, text: string, tone: 'ok' | 'gold' | 'big' | 'plain' = 'plain') {
  if (prefersReducedMotion()) return
  const c = centerOf(target)
  const host = layer()
  if (!c || !host) return
  const el = document.createElement('div')
  el.className = 'qfeel-float'
  if (tone !== 'plain') el.dataset.tone = tone
  el.textContent = text
  el.style.left = `${c.x}px`
  el.style.top = `${c.y - 8}px`
  host.appendChild(el)
  if (!canAnimate(el)) {
    window.setTimeout(() => el.remove(), 900)
    return
  }
  const anim = el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 0 },
      { transform: 'translate(-50%, -110%) scale(1.12)', opacity: 1, offset: 0.25 },
      { transform: 'translate(-50%, -150%) scale(1)', opacity: 1, offset: 0.7 },
      { transform: 'translate(-50%, -190%) scale(0.96)', opacity: 0 },
    ],
    { duration: tone === 'big' ? 1300 : 1000, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  )
  anim.onfinish = () => el.remove()
}

/** 金豆雨：从元素位置往上抛，再落到屏幕右上角（金豆计数的位置）。 */
export function coinShower(target: Element | null | undefined, coins: number) {
  if (prefersReducedMotion()) return
  const c = centerOf(target)
  const host = layer()
  if (!c || !host) return
  const n = Math.max(3, Math.min(14, coins))
  const destX = window.innerWidth - 48
  const destY = 28
  for (let i = 0; i < n; i += 1) {
    const coin = document.createElement('i')
    coin.className = 'qfeel-coin'
    coin.style.left = `${c.x - 9}px`
    coin.style.top = `${c.y - 9}px`
    host.appendChild(coin)
    if (!canAnimate(coin)) {
      coin.remove()
      continue
    }
    const spreadX = (Math.random() - 0.5) * 160
    const upY = -70 - Math.random() * 90
    const tx = destX - c.x
    const ty = destY - c.y
    const anim = coin.animate(
      [
        { transform: 'translate(0,0) scale(0.4) rotate(0deg)', opacity: 0 },
        { transform: `translate(${spreadX}px, ${upY}px) scale(1.05) rotate(180deg)`, opacity: 1, offset: 0.38 },
        { transform: `translate(${spreadX * 0.6}px, ${upY * 0.6}px) scale(1) rotate(260deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${tx}px, ${ty}px) scale(0.45) rotate(540deg)`, opacity: 0.2 },
      ],
      { duration: 1100 + i * 45, delay: i * 40, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'backwards' },
    )
    anim.onfinish = () => coin.remove()
  }
}

/** 屏幕上方的小喜报（彩蛋 / 称号 / 连击里程碑）。 */
export function celebrateToast(icon: string, title: string, sub = '') {
  const host = layer()
  if (!host) return
  host.querySelectorAll('.qfeel-toast').forEach((node) => node.remove())
  const el = document.createElement('div')
  el.className = 'qfeel-toast'
  const i = document.createElement('span')
  i.textContent = icon
  const t = document.createElement('div')
  const b = document.createElement('b')
  b.textContent = title
  t.appendChild(b)
  if (sub) {
    const s = document.createElement('div')
    s.style.fontSize = '0.75rem'
    s.style.opacity = '0.75'
    s.textContent = sub
    t.appendChild(s)
  }
  el.append(i, t)
  host.appendChild(el)
  window.setTimeout(() => el.remove(), 2500)
}
