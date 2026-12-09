export type AppLayoutMode = 'standard' | 'immersive' | 'mindmap'

export interface AppRouteLayoutMeta {
  pattern: RegExp
  layoutMode: Exclude<AppLayoutMode, 'standard'>
}

export const APP_ROUTE_LAYOUT_META: readonly AppRouteLayoutMeta[] = [
  { pattern: /^\/freestyle(?:\/|$)/, layoutMode: 'immersive' },
  { pattern: /^\/palaces\/\d+\/review$/, layoutMode: 'immersive' },
  { pattern: /^\/english\/practice\/(?!review(?:\/|$))[^/]+$/, layoutMode: 'immersive' },
  { pattern: /^\/knowledge$/, layoutMode: 'mindmap' },
  { pattern: /^\/palaces\/\d+(?:\/edit)?$/, layoutMode: 'mindmap' },
]

export function resolveAppLayoutMode(pathname: string): AppLayoutMode {
  return APP_ROUTE_LAYOUT_META.find((meta) => meta.pattern.test(pathname))?.layoutMode ?? 'standard'
}
