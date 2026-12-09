import { readAiRemediationPrefs, writeAiRemediationPrefs, type AiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import type { RemediationDoc } from './remediationModel'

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
