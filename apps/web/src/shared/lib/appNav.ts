/**
 * 沉浸式页面（刷题流、随心）没有底部导航栏，靠这个事件让外壳弹出「切换页面」面板。
 */
export const OPEN_APP_NAV_EVENT = 'memory-anki:open-app-nav'

export function openAppNav() {
  window.dispatchEvent(new CustomEvent(OPEN_APP_NAV_EVENT))
}
