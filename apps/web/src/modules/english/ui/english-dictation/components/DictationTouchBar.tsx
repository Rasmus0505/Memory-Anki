import { ChevronLeft, ChevronRight, Gauge, Lightbulb, Mic, RotateCcw } from 'lucide-react'

interface DictationTouchBarProps {
  speed: number
  onPrevious: () => void
  onReplay: () => void
  onHint: () => void
  onCycleSpeed: () => void
  onNext: () => void
  /** mixed mode: skip the spelling and speak this sentence */
  onSpeak?: () => void
}

/** 手机没有键盘快捷键：把最常用的动作放在拇指够得到的底部，一键完成。 */
export function DictationTouchBar({ speed, onPrevious, onReplay, onHint, onCycleSpeed, onNext, onSpeak }: DictationTouchBarProps) {
  // 点按钮不能抢走输入框焦点，否则键盘会收起。
  const keepFocus = (event: React.PointerEvent) => event.preventDefault()
  return (
    <nav
      className="ed-touchbar"
      aria-label="听写快捷操作"
      data-testid="english-dictation-touchbar"
      style={{ gridTemplateColumns: `repeat(${onSpeak ? 6 : 5}, minmax(0, 1fr))` }}
    >
      <button type="button" onPointerDown={keepFocus} onClick={onPrevious} aria-label="上一句"><ChevronLeft /><span>上句</span></button>
      <button type="button" onPointerDown={keepFocus} onClick={onReplay} aria-label="重播本句"><RotateCcw /><span>重播</span></button>
      <button type="button" onPointerDown={keepFocus} onClick={onHint} aria-label="提示一个词"><Lightbulb /><span>提示</span></button>
      <button type="button" onPointerDown={keepFocus} onClick={onCycleSpeed} aria-label={`播放速度 ${speed} 倍，点按切换`}><Gauge /><span>{speed}×</span></button>
      {onSpeak ? (
        <button type="button" onPointerDown={keepFocus} onClick={onSpeak} aria-label="跳过拼写，直接跟读"><Mic /><span>跟读</span></button>
      ) : null}
      <button type="button" onPointerDown={keepFocus} onClick={onNext} aria-label="下一句 / 跳过"><ChevronRight /><span>下句</span></button>
    </nav>
  )
}
