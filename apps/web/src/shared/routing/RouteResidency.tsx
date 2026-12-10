import { createContext, useContext, useRef, type ReactNode } from 'react'

export interface RouteResidencyValue {
  isActive: boolean
  pathname: string
  fullPath: string
  becameActiveAt: number
}

const RouteResidencyContext = createContext<RouteResidencyValue>({
  isActive: true,
  pathname: '/',
  fullPath: '/',
  becameActiveAt: 0,
})

export function RouteResidencyProvider({ value, children }: { value: RouteResidencyValue; children: ReactNode }) {
  return <RouteResidencyContext.Provider value={value}>{children}</RouteResidencyContext.Provider>
}

export function useRouteResidency() {
  return useContext(RouteResidencyContext)
}

/**
 * 页面在后台常驻时（被切走、display:none），它挂在 window 上的键盘快捷键
 * 不能再响应——否则在别的页面按 1–4 会给后台的卡片打分。
 * 在全局键盘监听里先看一眼：`if (!activeRef.current) return`。
 */
export function useRouteActiveRef() {
  const { isActive } = useContext(RouteResidencyContext)
  const ref = useRef(isActive)
  ref.current = isActive
  return ref
}
