import { readAiRemediationPrefs, writeAiRemediationPrefs, type AiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import type { RemediationDoc } from './remediationModel'

/**
 * 补漏设置只有一份（`ai_remediation_prefs`，跨轮次、跨设备）。每一轮的补漏记录里也存一份当前设置：
 * 新一轮从这份偏好开始，在刷题流里改了任何一项都写回偏好——下一轮、别的设备、别的刷题入口都沿用，
 * 不会再出现「明明选了复制 / 导入，换一轮又变回 AI 自动出题」。
 */
export type RemediationSettingKey = 'mode' | 'trigger' | 'placement' | 'continuation' | 'batch_mode' | 'batch_value'
export type RemediationSettings = Pick<RemediationDoc, RemediationSettingKey>

export const SETTING_KEYS: readonly RemediationSettingKey[] = ['mode', 'trigger', 'placement', 'continuation', 'batch_mode', 'batch_value']

export function settingsFromPrefs(prefs: AiRemediationPrefs = readAiRemediationPrefs()): RemediationSettings {
  return {
    mode: prefs.mode === 'automatic' ? 'ai' : 'manual',
    trigger: prefs.triggerTiming === 'blocking' ? 'inline' : prefs.triggerTiming === 'after_round' ? 'after_main' : 'background',
    placement: prefs.placement === 'random_interleave' ? 'insert' : 'block',
    continuation: prefs.escalation === 'until_all_correct' ? 'auto' : 'confirm',
    batch_mode: prefs.batchMode,
    batch_value: prefs.batchValue,
  }
}

export function prefsPatchFromSettings(patch: Partial<RemediationDoc>): Partial<AiRemediationPrefs> {
  const out: Partial<AiRemediationPrefs> = {}
  if (patch.mode) out.mode = patch.mode === 'ai' ? 'automatic' : 'manual'
  if (patch.trigger) out.triggerTiming = patch.trigger === 'inline' ? 'blocking' : patch.trigger === 'after_main' ? 'after_round' : 'background'
  if (patch.placement) out.placement = patch.placement === 'insert' ? 'random_interleave' : 'remediation_block'
  if (patch.continuation) out.escalation = patch.continuation === 'auto' ? 'until_all_correct' : 'confirm'
  if (patch.batch_mode) out.batchMode = patch.batch_mode
  if (patch.batch_value != null) out.batchValue = patch.batch_value
  return out
}

/** 在刷题流里改了补漏设置：写回全局偏好（只写设置本身，没变就不写）。 */
export function rememberSettings(patch: Partial<RemediationDoc>) {
  const prefsPatch = prefsPatchFromSettings(patch)
  if (!Object.keys(prefsPatch).length) return
  const current = readAiRemediationPrefs()
  const changed = (Object.keys(prefsPatch) as (keyof AiRemediationPrefs)[]).some((key) => current[key] !== prefsPatch[key])
  if (changed) writeAiRemediationPrefs(prefsPatch)
}
