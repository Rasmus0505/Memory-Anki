import { useCallback, useRef, useState } from 'react'
import { request } from '@/shared/api/http'
import type { AiRuntimeOptions } from '@/shared/api/contracts'
import { buildBlueprintPrompt, parseBlueprint, type Blueprint } from './blueprintModel'

export type BlueprintPhase = 'idle' | 'loading' | 'ready' | 'error'

export interface BlueprintRequest {
  subject: string
  chapter: string
  palaceTitle: string
  outline: string
  wrongStem: string
  options: readonly { id?: string; text?: string }[]
  selectedText: string
  correctText: string
  wrongHistory?: readonly string[]
  exactPoints?: number | null
  maxPoints?: number | null
}

export interface BlueprintState {
  phase: BlueprintPhase
  blueprint: Blueprint
  error: string | null
}

/**
 * 命题蓝图阶段：出题前先让 AI 给方案，学习者删改确认后再正式出题。
 *
 * 蓝图是一次便宜的前置调用（几百 token），换来的是把「AI 跑偏到相邻考点」拦在出题之前，
 * 而不是等题出完了才发现。
 */
export function useBlueprint() {
  const [state, setState] = useState<BlueprintState>({
    phase: 'idle',
    blueprint: { points: [] },
    error: null,
  })
  const epoch = useRef(0)

  const load = useCallback(
    async (input: BlueprintRequest, aiOptions: AiRuntimeOptions, effort?: 'off' | 'low' | 'medium' | 'high') => {
      const run = ++epoch.current
      setState({ phase: 'loading', blueprint: { points: [] }, error: null })
      try {
        const prompt = buildBlueprintPrompt(input)
        const response = await request<{ text: string }>('/quiz-remediation/blueprint', {
          method: 'POST',
          body: JSON.stringify({ prompt, ai_options: aiOptions, reasoning_effort: effort }),
          persistence: false,
          timeoutMs: 120_000,
        })
        if (run !== epoch.current) return
        const parsed = parseBlueprint(response.text, {
          maxPoints: input.maxPoints ?? input.exactPoints ?? null,
        })
        if (!parsed.blueprint.points.length) {
          setState({ phase: 'error', blueprint: { points: [] }, error: parsed.errors[0] ?? 'AI 没有给出考点。' })
          return
        }
        setState({ phase: 'ready', blueprint: parsed.blueprint, error: null })
      } catch (error) {
        if (run !== epoch.current) return
        setState({
          phase: 'error',
          blueprint: { points: [] },
          error: error instanceof Error ? error.message : '蓝图生成失败，请重试。',
        })
      }
    },
    [],
  )

  const update = useCallback((blueprint: Blueprint) => {
    setState((current) => ({ ...current, blueprint }))
  }, [])

  const reset = useCallback(() => {
    epoch.current += 1
    setState({ phase: 'idle', blueprint: { points: [] }, error: null })
  }, [])

  return { state, load, update, reset }
}
