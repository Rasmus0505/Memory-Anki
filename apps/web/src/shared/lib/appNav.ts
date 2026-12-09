export const OPEN_APP_NAV_EVENT = 'memory-anki:open-app-nav'

export function openAppNav() {
  window.dispatchEvent(new CustomEvent(OPEN_APP_NAV_EVENT))
}
