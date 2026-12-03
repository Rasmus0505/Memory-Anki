import { useEffect, useRef, useState } from 'react'
import type { AiRuntimeOptions } from '@/shared/api/contracts'
import { request } from '@/shared/api/http'
import { mergeDiagnosisEntries, type RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { RemediationParseResult, RemediationQuestionItem } from './remediationJsonParser'

export interface AutomaticRemediationJob {
  palaceId: number
  prompt: string
  sourceQuestionIds?: readonly number[]
  unitIds?: readonly string[]
}
export interface AutomaticRemediationStatus {
  phase: 'idle' | 'generating' | 'ready' | 'error'
  completed: number
  total: number
  items: RemediationQuestionItem[]
  diagnoses?: RemediationDiagnosisEntry[]
  skipped: number
  error: string | null
}
const EMPTY: AutomaticRemediationStatus = {
  phase: 'idle',
  completed: 0,
  total: 0,
  items: [],
  diagnoses: [],
  skipped: 0,
  error: null,
}

/** Only the active learning round may receive results; each request is a fresh palace context. */
export function useAutomaticRemediation(roundId: string) {
  const [status, setStatus] = useState<AutomaticRemediationStatus>(EMPTY)
  const epoch = useRef(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    epoch.current += 1
    controller.current?.abort()
    setStatus(EMPTY)
    return () => { epoch.current += 1; controller.current?.abort() }
  }, [roundId])

  const generate = async (
    buildJobs: () => Promise<AutomaticRemediationJob[]>,
    aiOptions: AiRuntimeOptions,
    parse: (text: string, job: AutomaticRemediationJob) => RemediationParseResult,
    effort?: 'off' | 'low' | 'medium' | 'high',
    onReady?: () => void,
  ) => {
    const run = ++epoch.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setStatus({ ...EMPTY, phase: 'generating' })
    const items: RemediationQuestionItem[] = []
    let diagnoses: RemediationDiagnosisEntry[] = []
    let skipped = 0
    let completed = 0
    let total = 0
    try {
      const jobs = await buildJobs()
      if (run !== epoch.current) return
      if (jobs.length === 0) throw new Error('没有选中的范围。')
      total = jobs.length
      setStatus({ ...EMPTY, phase: 'generating', total })
      for (const job of jobs) {
        if (run !== epoch.current) return
        const response = await request<{ text: string }>('/quiz-remediation/generate', {
          method: 'POST', body: JSON.stringify({ prompt: job.prompt, ai_options: aiOptions, reasoning_effort: effort }),
          persistence: false, timeoutMs: 200_000, signal: abort.signal,
        })
        if (run !== epoch.current) return
        const result = parse(response.text, job)
        const accepted = result.items.filter((item) => !job.sourceQuestionIds || (
          (
            (item.remediationMeta.derivedFromQuestionId != null && job.sourceQuestionIds.includes(item.remediationMeta.derivedFromQuestionId))
            || (item.remediationMeta.rootSourceId != null && job.sourceQuestionIds.includes(item.remediationMeta.rootSourceId))
          )
          && item.remediationMeta.palaceId === job.palaceId
        ))
        skipped += result.items.length - accepted.length
        if (!accepted.length) throw new Error(result.items.length ? 'AI 返回题目的来源不属于当前宫殿或选中原题，已拒绝导入。' : result.errors[0]?.message ?? 'AI 没有返回可用题目。')
        items.push(...accepted)
        if (result.diagnoses?.length) {
          diagnoses = mergeDiagnosisEntries(diagnoses, result.diagnoses)
        }
        skipped += result.errors.length
        completed += 1
        setStatus({ phase: 'generating', completed, total, items: [...items], diagnoses: [...diagnoses], skipped, error: null })
      }
      setStatus({ phase: 'ready', completed, total, items, diagnoses, skipped, error: null })
      onReady?.()
    } catch (error) {
      if (run !== epoch.current) return
      setStatus({ phase: 'error', completed, total, items, diagnoses, skipped,
        error: error instanceof Error ? error.message : '生成失败，请重试。' })
      return
    }
  }
  const reset = () => { epoch.current += 1; controller.current?.abort(); setStatus(EMPTY) }
  return { status, generate, reset }
}
