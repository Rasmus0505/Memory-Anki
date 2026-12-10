/**
 * 每个常驻页面自己的整窗滚动位置（由 AppRouter 维护）。
 * 页面切换时窗口滚动条是共用的，这里是唯一可信的记录：
 * 切走时它保留着离开前的位置，不会被新页面的滚动污染。
 */
const scrollByPathname = new Map<string, number>()

export function rememberResidentScroll(pathname: string, scrollY: number) {
  scrollByPathname.set(pathname, scrollY)
}

export function readResidentScroll(pathname: string): number | null {
  return scrollByPathname.get(pathname) ?? null
}

export function forgetResidentScroll(pathname: string) {
  scrollByPathname.delete(pathname)
}
