import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import NProgress from 'nprogress'

// NProgress 配置：禁用 spinner（只用顶部进度条），速度适中
NProgress.configure({ showSpinner: false, minimum: 0.15, trickleSpeed: 120 })

export function RouteProgressBar() {
  const location = useLocation()
  const prevPathname = useRef(location.pathname)

  useEffect(() => {
    if (prevPathname.current !== location.pathname) {
      NProgress.done()
      prevPathname.current = location.pathname
    }
  }, [location.pathname])

  useEffect(() => {
    const handleDone = () => NProgress.done()

    window.addEventListener('beforeunload', handleDone)
    return () => window.removeEventListener('beforeunload', handleDone)
  }, [])

  return null
}

export function startRouteProgress() {
  NProgress.start()
}

export function doneRouteProgress() {
  NProgress.done()
}
