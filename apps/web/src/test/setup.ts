import { configure } from '@testing-library/react';(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

configure({ asyncUtilTimeout: 3000 })

// jsdom 没有 ResizeObserver；radix 的 Slider/useSize 等组件在挂载时需要它。
if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub
}
