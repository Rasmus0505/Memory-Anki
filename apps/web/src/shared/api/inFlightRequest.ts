const inFlightRequests = new Map<string, Promise<unknown>>()

export function shareInFlightRequest<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key)
  if (existing) return existing as Promise<T>

  const pending = loader()
  inFlightRequests.set(key, pending)
  const release = () => {
    if (inFlightRequests.get(key) === pending) { inFlightRequests.delete(key) }
  }
  void pending.then(release, release)
  return pending
}

/** Drop a shared entry so the next caller issues a fresh request. */
export function invalidateSharedRequest(key: string): void {
  inFlightRequests.delete(key)
}