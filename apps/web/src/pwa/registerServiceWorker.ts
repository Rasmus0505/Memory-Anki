const RELEASE_CHECK_MS = 60_000

function isDesktopClient() { return window.memoryAnkiDesktopTimer?.isDesktop === true }
function requestSkipWaiting(worker: ServiceWorker | null) { worker?.postMessage({ type: 'SKIP_WAITING' }) }

/**
 * A ready update activates silently in the background and never reloads or prompts.
 *
 * Reloading in place throws away everything the learner is holding: the open
 * quiz, the half-rated card, the palace map they are reading. The new worker
 * takes control quietly in the background while retaining the previous cache
 * generation for the active page, and the new release is picked up automatically
 * on the next launch or navigation.
 */
export function shouldAutoReloadForControllerChange(_input: {
  pathname?: string
  userInteracted: boolean
}): boolean {
  return false
}

async function checkRelease(registration: ServiceWorkerRegistration) {
  try {
    const response = await fetch('/release.json', { cache: 'no-store' })
    if (!response.ok) return
    const release = await response.json() as { releaseId?: string }
    if (release.releaseId && release.releaseId !== __MEMORY_ANKI_RELEASE_ID__) {
      await registration.update()
      requestSkipWaiting(registration.waiting)
    }
  } catch { /* offline checks are retried later */ }
}

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !import.meta.env.PROD || !('serviceWorker' in navigator)) return
  if (isDesktopClient()) {
    void navigator.serviceWorker.getRegistrations().then((items) => Promise.all(items.map((item) => item.unregister())))
    return
  }

  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((registration) => {
      requestSkipWaiting(registration.waiting)
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) requestSkipWaiting(worker)
        })
      })
      const runCheck = () => void checkRelease(registration)
      runCheck()
      // 后台标签页跳过轮询（省电省流量）；回到前台时 visibilitychange 会立即补查。
      window.setInterval(() => {
        if (document.visibilityState === 'visible') runCheck()
      }, RELEASE_CHECK_MS)
      window.addEventListener('online', runCheck)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') runCheck()
      })
    }).catch((error) => console.info('[memory-anki] PWA service worker registration skipped.', error))
  })
}
