export function unitFlipTargetUids(nodeUids: Iterable<string> | null | undefined, anchorUid?: string | null): string[] {
  const ids = new Set<string>()
  for (const raw of nodeUids ?? []) {
    const uid = String(raw || '').trim()
    if (uid) ids.add(uid)
  }
  const anchor = String(anchorUid || '').trim()
  if (anchor) ids.add(anchor)
  return [...ids]
}
