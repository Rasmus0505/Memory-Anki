import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as preferencesApi from '@/modules/settings/domain/preferences-entity/api'
import ProfileAiPage from '@/modules/settings/ui/profile/ProfileAiPage'
import { appConfirm } from '@/shared/components/ui/native-dialog'
import type { AiModelSettingsResponse } from '@/shared/api/contracts'

vi.mock('@/shared/components/ui/native-dialog', () => ({
  appConfirm: vi.fn(),
}))

vi.mock('@/shared/feedback/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

const CUSTOM_PROVIDER = {
  key: 'custom_relay',
  label: '我的中转',
  is_custom: true,
  protocol: 'gemini' as const,
  api_key_masked: 'sk-****1234',
  has_api_key: true,
  base_url: 'https://relay.example/v1beta',
  api_key_config_key: 'ai_provider_private.custom_relay.api_key',
  base_url_config_key: 'ai_provider_private.custom_relay.base_url',
  api_key_source: 'db' as const,
  base_url_source: 'db' as const,
  model_count: 1,
}

const UNCONFIGURED_BUILTIN_PROVIDER = {
  key: 'dashscope',
  label: 'DashScope',
  api_key_masked: '',
  has_api_key: false,
  base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  api_key_config_key: 'dashscope_api_key',
  base_url_config_key: 'dashscope_base_url',
  api_key_source: 'default' as const,
  base_url_source: 'default' as const,
  model_count: 10,
}

const CUSTOM_MODEL = {
  key: 'custom_relay:gemini-2.5-pro',
  label: 'Gemini 2.5 Pro',
  api_model: 'gemini-2.5-pro',
  display_name: 'Gemini 2.5 Pro',
  provider: 'custom_relay',
  provider_label: '我的中转',
  protocol: 'gemini' as const,
  model_type: 'llm' as const,
  model_type_label: '大语言',
  has_vision: true,
  supports_thinking: true,
  supports_temperature: true,
  structured_output_mode: 'json_object' as const,
  is_builtin: false,
  is_active: true,
  default_base_url: 'https://relay.example/v1beta',
}

const BASE_RESPONSE: AiModelSettingsResponse = {
  providers: [UNCONFIGURED_BUILTIN_PROVIDER, CUSTOM_PROVIDER],
  categories: [],
  models: [CUSTOM_MODEL],
  scenes: [
    {
      key: 'quiz_remediation',
      label: '错题自动补漏',
      description: '按学习轮次和宫殿生成临时补漏题。',
      category_key: 'llm',
      category_label: '大语言',
      config_key: 'scene_model_quiz_remediation',
      thinking_config_key: 'scene_model_quiz_remediation_thinking_enabled',
      default_model: CUSTOM_MODEL.key,
      current_model: CUSTOM_MODEL.key,
      default_thinking_enabled: true,
      current_thinking_enabled: true,
      effective_model: CUSTOM_MODEL.key,
      effective_thinking_enabled: true,
      reasoning_effort: 'medium',
      inherits_category_default: false,
      available_models: [CUSTOM_MODEL],
      source_location: 'apps/api/src/memory_anki/modules/quiz/application/ai_remediation_generation.py',
    },
  ],
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/profile/ai']}>
      <ProfileAiPage />
    </MemoryRouter>,
  )
}

describe('ProfileAiPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.mocked(appConfirm).mockResolvedValue(true)
  })

  it('shows only quiz AI config and custom providers, omitting legacy tabs and unconfigured builtins', async () => {
    vi.spyOn(preferencesApi, 'getAiModelScenariosApi').mockResolvedValue(BASE_RESPONSE)

    renderPage()

    expect(await screen.findByText('刷题自动补漏')).toBeTruthy()
    expect(screen.getByText('我的中转')).toBeTruthy()
    expect(screen.queryByText('DashScope')).toBeNull()
    expect(screen.queryByText('停用全部 AI')).toBeNull()
    expect(screen.queryByRole('button', { name: '提示词块' })).toBeNull()
    expect(screen.queryByRole('button', { name: '观测' })).toBeNull()
  })

  it('saves quiz remediation model, thinking toggle, and reasoning effort', async () => {
    vi.spyOn(preferencesApi, 'getAiModelScenariosApi').mockResolvedValue(BASE_RESPONSE)
    const updateSpy = vi
      .spyOn(preferencesApi, 'updateAiModelScenariosApi')
      .mockResolvedValue({
        ...BASE_RESPONSE,
        scenes: [
          {
            ...BASE_RESPONSE.scenes[0],
            reasoning_effort: 'high',
          },
        ],
      })

    renderPage()

    const effortSelect = await screen.findByLabelText('思考强度')
    fireEvent.change(effortSelect, { target: { value: 'high' } })

    const saveBtn = screen.getByRole('button', { name: '保存配置' })
    expect(saveBtn.hasAttribute('disabled')).toBe(false)
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        scene_updates: {
          quiz_remediation: {
            default_model: CUSTOM_MODEL.key,
            default_thinking_enabled: true,
            reasoning_effort: 'high',
          },
        },
      })
    })
  })

  it('deletes a custom provider by removing its models first', async () => {
    vi.spyOn(preferencesApi, 'getAiModelScenariosApi').mockResolvedValue(BASE_RESPONSE)
    const deleteModelSpy = vi
      .spyOn(preferencesApi, 'deleteAiModelApi')
      .mockResolvedValue({ ...BASE_RESPONSE, models: [] })
    const updateSpy = vi
      .spyOn(preferencesApi, 'updateAiModelScenariosApi')
      .mockResolvedValue({
        ...BASE_RESPONSE,
        providers: [UNCONFIGURED_BUILTIN_PROVIDER],
        models: [],
      })

    renderPage()

    const deleteBtn = await screen.findByRole('button', { name: '删除 我的中转' })
    fireEvent.click(deleteBtn)

    await waitFor(() => {
      expect(deleteModelSpy).toHaveBeenCalledWith(CUSTOM_MODEL.key)
      expect(updateSpy).toHaveBeenCalledWith({
        provider_updates: { custom_relay: { delete: true } },
      })
    })
  })
})
