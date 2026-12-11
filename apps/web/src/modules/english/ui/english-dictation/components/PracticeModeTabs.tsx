import { cn } from '@/shared/lib/utils'
import type { EnglishPracticeMode } from '@/modules/settings/public'

const TABS: Array<{ mode: EnglishPracticeMode; label: string; title: string }> = [
  { mode: 'shadow', label: '跟读', title: '只跟读：听原声、录下来对比' },
  { mode: 'dictation', label: '听写', title: '只听写：逐字拼写每一句' },
  { mode: 'mixed', label: '混合', title: '混合：先听写一句，写完自动跟读这一句' },
]

interface PracticeModeTabsProps {
  mode: EnglishPracticeMode
  onPick: (mode: EnglishPracticeMode) => void
}

/** The three ways to practise one film, shared by the shadow and dictation headers. Tab cycles them. */
export function PracticeModeTabs({ mode, onPick }: PracticeModeTabsProps) {
  return (
    <div className="sh-modes" role="tablist" aria-label="练习方式（Tab 切换）">
      {TABS.map((tab) => (
        <button
          key={tab.mode}
          type="button"
          role="tab"
          aria-selected={tab.mode === mode}
          className={cn(tab.mode === mode && 'is-on')}
          onClick={() => onPick(tab.mode)}
          title={`${tab.title} · Tab 切换`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
