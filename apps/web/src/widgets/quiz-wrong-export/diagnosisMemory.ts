export type DiagnosisRootCause = 'blank' | 'confuse' | 'causal' | 'transfer'

export interface RemediationDiagnosisEntry {
  id: string
  unitId?: string | null
  unitTitle: string
  palaceId?: number | null
  rootCause: DiagnosisRootCause
  stuckPoints: string[]
  fixedPoints: string[]
  nextAngle: string
  updatedRound: number
  userEdited?: boolean
}

export const DIAGNOSIS_ROOT_CAUSE_LABELS: Record<DiagnosisRootCause, string> = {
  blank: '概念空白',
  confuse: '兄弟混淆',
  causal: '因果反转',
  transfer: '迁移失误',
}

const VALID_ROOT_CAUSES = new Set<DiagnosisRootCause>(['blank', 'confuse', 'causal', 'transfer'])

function normalizeText(value: unknown, maxLen: number): string {
  const cleaned = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned
}

function normalizeStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' && raw.trim()
      ? [raw]
      : []
  const seen = new Set<string>()
  const result: string[] = []
  for (const entry of items) {
    const text = normalizeText(entry, maxLen)
    if (!text || seen.has(text)) continue
    seen.add(text)
    result.push(text)
    if (result.length >= maxItems) break
  }
  return result
}

function normalizeUnitKey(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

export function normalizeDiagnosisRootCause(raw: unknown): DiagnosisRootCause {
  const val = String(raw ?? '').trim().toLowerCase()
  if (VALID_ROOT_CAUSES.has(val as DiagnosisRootCause)) return val as DiagnosisRootCause
  if (val.includes('空') || val.includes('忘') || val.includes('anchor')) return 'blank'
  if (val.includes('因') || val.includes('果') || val.includes('逻辑')) return 'causal'
  if (val.includes('迁') || val.includes('境') || val.includes('应用')) return 'transfer'
  return 'confuse'
}

export function parseDiagnosisEntryRecord(
  raw: unknown,
  fallbackRound: number,
  index = 0,
): RemediationDiagnosisEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const unitTitle = normalizeText(rec.u ?? rec.unit ?? rec.unitTitle ?? rec.unit_title, 40)
  const stuckPoints = normalizeStringList(rec.stuck ?? rec.stuckPoints ?? rec.stuck_points ?? rec.issues, 2, 36)
  const fixedPoints = normalizeStringList(rec.fixed ?? rec.fixedPoints ?? rec.fixed_points ?? rec.resolved, 4, 36)
  const nextAngle = normalizeText(rec.next ?? rec.nextAngle ?? rec.next_angle ?? rec.strategy, 42)
  if (!unitTitle && stuckPoints.length === 0 && !nextAngle) return null

  const title = unitTitle || `薄弱单元 ${index + 1}`
  const unitIdRaw = typeof rec.unitId === 'string' ? rec.unitId.trim() : typeof rec.unit_id === 'string' ? rec.unit_id.trim() : ''
  const palaceRaw = Number(rec.palaceId ?? rec.palace_id)
  const palaceId = Number.isInteger(palaceRaw) && palaceRaw > 0 ? palaceRaw : null
  const roundRaw = Number(rec.updatedRound ?? rec.round)
  const updatedRound = Number.isInteger(roundRaw) && roundRaw > 0 ? roundRaw : Math.max(1, fallbackRound)

  return {
    id: typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim()
      : `diag:${unitIdRaw || normalizeUnitKey(title)}`,
    unitId: unitIdRaw || null,
    unitTitle: title,
    palaceId,
    rootCause: normalizeDiagnosisRootCause(rec.root ?? rec.rootCause ?? rec.root_cause),
    stuckPoints,
    fixedPoints,
    nextAngle,
    updatedRound,
    userEdited: Boolean(rec.userEdited),
  }
}

export function mergeDiagnosisEntries(
  existing: readonly RemediationDiagnosisEntry[],
  incoming: readonly RemediationDiagnosisEntry[],
): RemediationDiagnosisEntry[] {
  if (incoming.length === 0) return [...existing]
  const next = existing.map((entry) => ({
    ...entry,
    stuckPoints: [...entry.stuckPoints],
    fixedPoints: [...entry.fixedPoints],
  }))

  for (const item of incoming) {
    const key = item.unitId || normalizeUnitKey(item.unitTitle)
    const idx = next.findIndex((entry) => {
      if (item.unitId && entry.unitId && entry.unitId === item.unitId) return true
      return normalizeUnitKey(entry.unitTitle) === normalizeUnitKey(item.unitTitle) || entry.id === item.id
    })
    if (idx < 0) {
      next.push({
        ...item,
        id: item.id || `diag:${key}`,
        stuckPoints: item.stuckPoints.slice(0, 2),
        fixedPoints: item.fixedPoints.slice(0, 4),
      })
      continue
    }
    const prev = next[idx]
    const mergedFixed = [...new Set([...prev.fixedPoints, ...item.fixedPoints])].slice(-4)
    const nextStuck = item.stuckPoints.length > 0 ? item.stuckPoints.slice(0, 2) : prev.stuckPoints
    next[idx] = {
      ...prev,
      unitId: item.unitId ?? prev.unitId,
      unitTitle: item.unitTitle || prev.unitTitle,
      palaceId: item.palaceId ?? prev.palaceId,
      rootCause: item.rootCause,
      stuckPoints: nextStuck,
      fixedPoints: mergedFixed,
      nextAngle: item.nextAngle || prev.nextAngle,
      updatedRound: Math.max(prev.updatedRound, item.updatedRound),
      userEdited: item.userEdited ?? false,
    }
  }
  return next
}

export function countDiagnosisStuckPoints(entries: readonly RemediationDiagnosisEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.stuckPoints.length, 0)
}

export function formatDiagnosisMemoryPromptBlock(
  entries: readonly RemediationDiagnosisEntry[],
): string {
  if (entries.length === 0) return ''
  const lines = entries.map((entry) => {
    const parts = [
      `- 单元「${entry.unitTitle}」（截至 R${entry.updatedRound} · 根因：${DIAGNOSIS_ROOT_CAUSE_LABELS[entry.rootCause]}）`,
    ]
    if (entry.stuckPoints.length > 0) {
      parts.push(`  仍顽固：${entry.stuckPoints.join('；')}`)
    }
    if (entry.fixedPoints.length > 0) {
      parts.push(`  已攻破：${entry.fixedPoints.join('；')}`)
    }
    if (entry.nextAngle) {
      parts.push(`  建议切入：${entry.nextAngle}`)
    }
    return parts.join('\n')
  })
  return `【前序轮次累积错因病历（必须在此基础上迭代更新 d，勿重复已攻破考点）】\n${lines.join('\n')}`
}
