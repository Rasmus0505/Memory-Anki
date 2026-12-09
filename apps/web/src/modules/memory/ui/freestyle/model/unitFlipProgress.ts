import type { RevealState } from '@/modules/memory/public'

export function unitFlipTargetUids(
  nodeUids: Iterable<string> | null | undefined,
  anchorUid?: string | null,
): string[] {
  const ids = new Set<string>()
  for (const raw of nodeUids ?? []) {
    const uid = String(raw || '').trim()
    if (uid) ids.add(uid)
  }
  const anchor = String(anchorUid || '').trim()
  if (anchor) ids.add(anchor)
  return [...ids]
}

export function countUnitFlipProgress(
  revealMap: Record<string, RevealState | undefined>,
  unitNodeUids: Iterable<string> | null | undefined,
  anchorUid?: string | null,
): { revealed: number; total: number } {
  const ids = new Set<string>()
  for (const raw of unitNodeUids ?? []) {
    const uid = String(raw || '').trim()
    if (uid) ids.add(uid)
  }
  const anchor = String(anchorUid || '').trim()
  if (anchor) ids.add(anchor)

  const total = ids.size
  let revealed = 0
  for (const uid of ids) {
    if ((revealMap[uid] ?? 'hidden') === 'revealed') revealed += 1
  }
  return { revealed: Math.max(0, Math.min(total, revealed)), total }
}
