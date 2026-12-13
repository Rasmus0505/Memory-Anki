import { toast as sonnerToast, type ExternalToast } from 'sonner'
import { playUiSound } from './uiSounds'

export const UNDO_TOAST_DURATION_MS = 8_000

function notify(kind: 'success' | 'error' | 'info' | 'warning' | 'message') {
  return (message: string, options?: ExternalToast) => {
    if (kind === 'success') playUiSound('chime')
    if (kind === 'error') playUiSound('thud')
    return sonnerToast[kind](message, options)
  }
}

export const toast = Object.assign(notify('message'), {
  success: notify('success'),
  error: notify('error'),
  info: notify('info'),
  warning: notify('warning'),
  message: notify('message'),
  loading: sonnerToast.loading,
  dismiss: sonnerToast.dismiss,
  custom: sonnerToast.custom,
  promise: sonnerToast.promise,
})

export type { ExternalToast }
