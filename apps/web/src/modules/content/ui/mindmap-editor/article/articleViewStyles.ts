import type { ArticleFontScale, ArticleMasteryInfo, ArticleStatusChip } from './mindMapArticleModel'

export const FONT_SCALE_VARS: Record<
  ArticleFontScale,
  {
    title: string
    section: string
    subsection: string
    lead: string
    body: string
    note: string
    sectionGap: string
  }
> = {
  compact: {
    title: 'text-[1.45rem] leading-[1.28]',
    section: 'text-[1.08rem] leading-[1.4]',
    subsection: 'text-[0.95rem] leading-[1.45]',
    lead: 'text-[0.875rem] leading-[1.6]',
    body: 'text-[0.875rem] leading-[1.72]',
    note: 'text-[0.8rem] leading-[1.6]',
    sectionGap: 'pt-5 mt-5',
  },
  comfortable: {
    title: 'text-[1.7rem] leading-[1.24]',
    section: 'text-[1.22rem] leading-[1.38]',
    subsection: 'text-[1.04rem] leading-[1.45]',
    lead: 'text-[0.96rem] leading-[1.65]',
    body: 'text-[0.96rem] leading-[1.82]',
    note: 'text-[0.86rem] leading-[1.65]',
    sectionGap: 'pt-7 mt-7',
  },
  large: {
    title: 'text-[1.95rem] leading-[1.22]',
    section: 'text-[1.36rem] leading-[1.38]',
    subsection: 'text-[1.14rem] leading-[1.45]',
    lead: 'text-[1.08rem] leading-[1.72]',
    body: 'text-[1.08rem] leading-[1.92]',
    note: 'text-[0.94rem] leading-[1.72]',
    sectionGap: 'pt-8 mt-8',
  },
}

export function statusChipStyle(chip: ArticleStatusChip): string {
  if (chip.style === 'filled') {
    if (chip.tone === 'danger') return 'border-destructive/30 bg-danger-soft text-danger-strong'
    if (chip.tone === 'success') return 'border-success/30 bg-success-soft text-success-strong'
    if (chip.tone === 'warning') return 'border-warning/30 bg-warning-soft text-warning-strong'
    if (chip.tone === 'info') return 'border-info/30 bg-info-soft text-info-strong'
    return 'border-border bg-secondary text-secondary-foreground'
  }
  if (chip.tone === 'danger') return 'border-destructive/40 text-destructive'
  if (chip.tone === 'success') return 'border-success/40 text-success'
  if (chip.tone === 'warning') return 'border-warning/40 text-warning'
  if (chip.tone === 'info') return 'border-info/40 text-info'
  return 'border-border text-muted-foreground'
}

export function masteryDotTone(mastery?: ArticleMasteryInfo): { className: string; title: string } | null {
  if (!mastery) return null
  const status = String(mastery.status || '').toLowerCase()
  const label = mastery.manualLabel || mastery.status
  if (status === 'mastered' || status === 'strong' || status === 'easy' || status === 'good') {
    return { className: 'bg-memory-strong', title: `掌握状态：${label}` }
  }
  if (status === 'weak' || status === 'again' || status === 'forgotten' || status === 'due') {
    return { className: 'bg-memory-weak', title: `掌握状态：${label}` }
  }
  if (status === 'medium' || status === 'hard' || status === 'learning') {
    return { className: 'bg-memory-medium', title: `掌握状态：${label}` }
  }
  if (status === 'new') {
    return { className: 'bg-memory-new', title: `掌握状态：${label}` }
  }
  return null
}

export function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value)
  }
  return value.replace(/["\\]/g, '\\$&')
}
