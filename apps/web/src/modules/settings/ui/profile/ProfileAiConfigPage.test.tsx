import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiWorkspacePage as ProfileAiConfigPage } from '@/modules/settings/ui/profile/AiWorkspacePage'
import * as aiLogsApi from '@/modules/settings/domain/ai-log-entity/api'
import * as profileApi from '@/modules/settings/domain/preferences-entity/api'
import * as nativeDialog from '@/shared/components/ui/native-dialog'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const baseResponse = {
  summary: {
    provider_count: 4,
    active_model_count: 2,
    scene_count: 2,
    recent_success_call_count: 3,
  },
  providers: [
    {
      key: 'dashscope',
      label: 'DashScope',
      api_key_masked: 'dash****key',
      has_api_key: true,
      base_url: 'https://dashscope.example/v1',
      api_key_config_key: 'dashscope_api_key',
      base_url_config_key: 'dashscope_base_url',
      api_key_source: 'db',
      base_url_source: 'db',
      model_count: 1,
      last_called_at: '2026-06-15T08:00:00',
      last_status: 'success',
      last_success_at: '2026-06-15T08:00:00',
      last_error_at: null,
      last_model: 'qwen3.5-flash',
    },
  ],
  categories: [
    {
      key: 'llm',
      label: '大语言',
      description: '测试分类',
      shared_model: 'qwen3.5-flash',
      shared_thinking_enabled: false,
      has_shared_config: true,
      scene_count: 2,
      custom_scene_count: 1,
      available_models: [
        {
          key: 'qwen3.5-flash',
          label: 'qwen3.5-flash（无视觉）',
          display_name: 'qwen3.5-flash',
          provider: 'qwen',
          provider_label: 'Qwen',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: false,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://dashscope.example/v1',
        },
        {
          key: 'glm-4.7-flash',
          label: 'GLM 4.7 Flash（无视觉）',
          display_name: 'GLM 4.7 Flash',
          provider: 'zhipu',
          provider_label: 'Zhipu',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: true,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://zhipu.example/v1',
        },
      ],
      scene_keys: ['ai_split', 'reading_sentence_rewrite', 'peg_association_suggestions'],
      scene_details: [
        { key: 'ai_split', label: 'AI 知识点拆分', description: '拆分知识点' },
        { key: 'reading_sentence_rewrite', label: '英语阅读句子改写', description: '改写句子' },
        { key: 'peg_association_suggestions', label: '挂钩联想', description: '为挂钩生成联想' },
      ],
    },
  ],
  models: [
    {
      key: 'qwen3.5-flash',
      label: 'qwen3.5-flash（无视觉）',
      display_name: 'qwen3.5-flash',
      provider: 'qwen',
      provider_label: 'Qwen',
      model_type: 'llm',
      model_type_label: '大语言',
      has_vision: false,
      supports_thinking: false,
      supports_temperature: true,
      is_builtin: true,
      is_active: true,
      default_base_url: 'https://dashscope.example/v1',
      usage_count: 1,
      bound_scene_labels: ['英语阅读句子改写'],
      last_used_at: '2026-06-15T08:00:00',
      last_status: 'success',
    },
    {
      key: 'glm-4.7-flash',
      label: 'GLM 4.7 Flash（无视觉）',
      display_name: 'GLM 4.7 Flash',
      provider: 'zhipu',
      provider_label: 'Zhipu',
      model_type: 'llm',
      model_type_label: '大语言',
      has_vision: false,
      supports_thinking: true,
      supports_temperature: true,
      is_builtin: true,
      is_active: true,
      default_base_url: 'https://zhipu.example/v1',
      usage_count: 1,
      bound_scene_labels: ['AI 知识点拆分'],
      last_used_at: null,
      last_status: 'never_used',
    },
  ],
  scenes: [
    {
      key: 'peg_association_suggestions',
      label: '挂钩联想',
      description: '为挂钩生成联想',
      category_key: 'llm',
      category_label: '大语言',
      config_key: 'scene_model_peg_association',
      thinking_config_key: 'scene_model_peg_association_thinking_enabled',
      default_model: 'glm-4.7-flash',
      current_model: 'glm-4.7-flash',
      default_thinking_enabled: true,
      current_thinking_enabled: true,
      effective_model: 'glm-4.7-flash',
      effective_thinking_enabled: true,
      inherits_category_default: false,
      available_models: [
        {
          key: 'qwen3.5-flash',
          label: 'qwen3.5-flash（无视觉）',
          display_name: 'qwen3.5-flash',
          provider: 'qwen',
          provider_label: 'Qwen',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: false,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://dashscope.example/v1',
        },
        {
          key: 'glm-4.7-flash',
          label: 'GLM 4.7 Flash（无视觉）',
          display_name: 'GLM 4.7 Flash',
          provider: 'zhipu',
          provider_label: 'Zhipu',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: true,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://zhipu.example/v1',
        },
      ],
      source_location: 'test.py',
      latest_resolved_model: null,
      last_called_at: '2026-06-15T08:00:00',
      last_status: 'success',
      resolved_provider: 'zhipu',
      resolved_model_label: 'GLM 4.7 Flash（无视觉）',
    },
    {
      key: 'ai_split',
      label: 'AI 知识点拆分',
      description: '拆分知识点',
      category_key: 'llm',
      category_label: '大语言',
      config_key: 'scene_model_ai_split',
      thinking_config_key: 'scene_model_ai_split_thinking_enabled',
      default_model: 'glm-4.7-flash',
      current_model: 'glm-4.7-flash',
      default_thinking_enabled: true,
      current_thinking_enabled: true,
      effective_model: 'glm-4.7-flash',
      effective_thinking_enabled: true,
      inherits_category_default: false,
      available_models: [
        {
          key: 'qwen3.5-flash',
          label: 'qwen3.5-flash（无视觉）',
          display_name: 'qwen3.5-flash',
          provider: 'qwen',
          provider_label: 'Qwen',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: false,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://dashscope.example/v1',
        },
        {
          key: 'glm-4.7-flash',
          label: 'GLM 4.7 Flash（无视觉）',
          display_name: 'GLM 4.7 Flash',
          provider: 'zhipu',
          provider_label: 'Zhipu',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: true,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://zhipu.example/v1',
        },
      ],
      source_location: 'test.py',
      latest_resolved_model: null,
      last_called_at: '2026-06-15T08:00:00',
      last_status: 'success',
      resolved_provider: 'zhipu',
      resolved_model_label: 'GLM 4.7 Flash（无视觉）',
    },
    {
      key: 'reading_sentence_rewrite',
      label: '英语阅读句子改写',
      description: '改写句子',
      category_key: 'llm',
      category_label: '大语言',
      config_key: 'scene_model_reading_sentence',
      thinking_config_key: 'scene_model_reading_sentence_thinking_enabled',
      default_model: 'qwen3.5-flash',
      current_model: 'qwen3.5-flash',
      default_thinking_enabled: false,
      current_thinking_enabled: false,
      effective_model: 'qwen3.5-flash',
      effective_thinking_enabled: false,
      inherits_category_default: true,
      available_models: [
        {
          key: 'qwen3.5-flash',
          label: 'qwen3.5-flash（无视觉）',
          display_name: 'qwen3.5-flash',
          provider: 'qwen',
          provider_label: 'Qwen',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: false,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://dashscope.example/v1',
        },
        {
          key: 'glm-4.7-flash',
          label: 'GLM 4.7 Flash（无视觉）',
          display_name: 'GLM 4.7 Flash',
          provider: 'zhipu',
          provider_label: 'Zhipu',
          model_type: 'llm',
          model_type_label: '大语言',
          has_vision: false,
          supports_thinking: true,
          supports_temperature: true,
          is_builtin: true,
          is_active: true,
          default_base_url: 'https://zhipu.example/v1',
        },
      ],
      source_location: 'test.py',
      latest_resolved_model: null,
      last_called_at: null,
      last_status: null,
      resolved_provider: null,
      resolved_model_label: null,
    },
  ],
} as const

function renderPage(initialEntry = '/profile?tab=scenes') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/profile" element={<ProfileAiConfigPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ProfileAiConfigPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(nativeDialog, 'appConfirm').mockResolvedValue(true)
  })

  it('creates independent custom providers and edits their protocol and name', async () => {
    const customProvider = { ...baseResponse.providers[0], key: 'custom_test', label: 'My gateway', protocol: 'gemini', is_custom: true, model_count: 0 }
    const customResponse = { ...baseResponse, providers: [...baseResponse.providers, customProvider] }
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(customResponse as never)
    const updateSpy = vi.spyOn(profileApi, 'updateAiModelScenariosApi').mockResolvedValue(customResponse as never)
    render(<MemoryRouter><ProfileAiConfigPage activeTab="access" /></MemoryRouter>)
    await screen.findByText('My gateway')
    fireEvent.change(screen.getByLabelText('接入名称'), { target: { value: 'Renamed gateway' } })
    fireEvent.change(screen.getByLabelText('接口协议'), { target: { value: 'openai' } })
    fireEvent.click(screen.getAllByRole('button', { name: '保存 Provider 配置' })[1])
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith({ provider_updates: { custom_test: { base_url: customProvider.base_url, label: 'Renamed gateway', protocol: 'openai' } } }))
    fireEvent.click(screen.getByRole('button', { name: '新增接入' }))
    fireEvent.change(screen.getAllByLabelText('接入名称').find((input) => input.id === 'new-provider-label')!, { target: { value: 'Second gateway' } })
    fireEvent.change(screen.getAllByLabelText('Base URL').find((input) => input.id === 'new-provider-base')!, { target: { value: 'https://second.example/v1' } })
    fireEvent.change(screen.getAllByLabelText('API Key').find((input) => input.id === 'new-provider-key')!, { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: '创建接入' }))
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2))
    const updates = updateSpy.mock.calls[1][0].provider_updates!
    expect(Object.keys(updates)[0]).toMatch(/^custom_/)
    expect(Object.values(updates)[0]).toEqual({ label: 'Second gateway', protocol: 'openai', base_url: 'https://second.example/v1', api_key: 'secret' })
  })

  it('deletes only custom providers without attached models', async () => {
    const customResponse = { ...baseResponse, providers: [...baseResponse.providers, { ...baseResponse.providers[0], key: 'custom_empty', label: 'Empty gateway', is_custom: true, protocol: 'openai', model_count: 0 }] }
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(customResponse as never)
    const updateSpy = vi.spyOn(profileApi, 'updateAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    render(<MemoryRouter><ProfileAiConfigPage activeTab="access" /></MemoryRouter>)
    await screen.findByText('Empty gateway')
    expect(screen.getAllByRole('button', { name: '删除接入' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '删除接入' }))
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith({ provider_updates: { custom_empty: { delete: true } } }))
  })

  it('discovers saved-provider models and prefills a separate local model registration', async () => {
    const customProvider = { ...baseResponse.providers[0], key: 'custom_discovery', label: 'Discovery gateway', protocol: 'gemini', is_custom: true, model_count: 0 }
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue({ ...baseResponse, providers: [customProvider] } as never)
    const discoverSpy = vi.spyOn(profileApi, 'discoverAiProviderModelsApi').mockResolvedValue({ items: [{ id: 'gemini-2.5-flash', display_name: 'Gemini Flash' }] })
    const saveSpy = vi.spyOn(profileApi, 'createOrUpdateAiModelApi').mockResolvedValue(baseResponse as never)
    renderPage('/profile?tab=access')
    await screen.findByText('Discovery gateway')
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }))
    await screen.findByRole('button', { name: '注册模型 gemini-2.5-flash' })
    expect(discoverSpy).toHaveBeenCalledWith('custom_discovery')
    expect(screen.getByRole('button', { name: '复制模型 ID gemini-2.5-flash' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '注册模型 gemini-2.5-flash' }))
    await screen.findByRole('dialog')
    expect((screen.getByLabelText('本地模型 ID') as HTMLInputElement).value).toBe('custom_discovery::gemini-2.5-flash')
    expect((screen.getByLabelText('上游模型 ID') as HTMLInputElement).value).toBe('gemini-2.5-flash')
    expect((screen.getByPlaceholderText('显示名称（可选）') as HTMLInputElement).value).toBe('Gemini Flash')
    expect(saveSpy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保存模型目录' }))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ key: 'custom_discovery::gemini-2.5-flash', api_model: 'gemini-2.5-flash', provider: 'custom_discovery', display_name: 'Gemini Flash' })))
  })

  it('reports discovery errors and empty responses without registering models', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(profileApi, 'discoverAiProviderModelsApi').mockRejectedValueOnce(new Error('模型列表不可用')).mockResolvedValueOnce({ items: [] })
    renderPage('/profile?tab=access')
    await screen.findByRole('button', { name: '获取模型列表' })
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '模型列表不可用')
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }))
    expect(await screen.findByText('该接入未返回可用模型。')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows custom-scene state and saves shared category config', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)
    const updateSpy = vi.spyOn(profileApi, 'updateAiModelScenariosApi').mockResolvedValue(baseResponse as never)

    renderPage()

    await waitFor(() => {
      expect(screen.getByText('通用配置')).toBeTruthy()
    })

    expect(screen.getByText('已单独配置')).toBeTruthy()
    expect(screen.getAllByText('挂钩联想').length).toBeGreaterThan(0)
    expect(screen.queryByText('简答题点评')).toBeNull()
    expect(screen.queryByText('AI 知识点拆分')).toBeNull()
    expect(screen.queryByText('英语阅读句子改写')).toBeNull()

    fireEvent.change(screen.getByLabelText('通用模型'), {
      target: { value: 'glm-4.7-flash' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存并覆盖全部场景' }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        category_updates: {
          llm: {
            default_model: 'glm-4.7-flash',
            default_thinking_enabled: false,
            apply_to_scenes: true,
          },
        },
      })
    })
  })

  it('restores a custom scene back to the shared model', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)
    const updateSpy = vi.spyOn(profileApi, 'updateAiModelScenariosApi').mockResolvedValue(baseResponse as never)

    renderPage()

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: '恢复通用配置' }).length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByRole('button', { name: '恢复通用配置' })[0])

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        scene_updates: {
          peg_association_suggestions: {
            default_model: 'qwen3.5-flash',
            current_model: 'qwen3.5-flash',
            default_thinking_enabled: false,
            current_thinking_enabled: false,
          },
        },
      })
    })
  })

  it('opens impact dialog before model delete', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)
    vi.spyOn(profileApi, 'getAiModelImpactApi').mockResolvedValue({
      model_key: 'qwen3.5-flash',
      model_label: 'qwen3.5-flash',
      exists: true,
      can_delete: false,
      usage_count: 1,
      bound_scene_labels: ['英语阅读句子改写'],
      scene_impacts: [
        {
          key: 'reading_sentence_rewrite',
          label: '英语阅读句子改写',
          category_key: 'llm',
          category_label: '大语言',
          config_key: 'scene_model_reading_sentence',
        },
      ],
      category_impacts: [],
    } as never)

    render(
      <MemoryRouter initialEntries={['/profile?tab=models']}>
        <Routes>
          <Route path="/profile" element={<ProfileAiConfigPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('模型目录')).toBeTruthy()
    })

    fireEvent.click(screen.getAllByRole('button', { name: '查看使用影响' })[0])

    await waitFor(() => {
      expect(screen.getByText('模型影响分析')).toBeTruthy()
      expect(screen.getByText('英语阅读句子改写')).toBeTruthy()
    })
  })

  it('loads observability logs and opens detail dialog', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({
      items: [
        {
          id: 'log-1',
          feature: 'AI 知识点拆分',
          operation: 'mindmap_ai_split',
          status: 'success',
          provider: 'qwen',
          base_url: 'https://dashscope.example/v1',
          model: 'qwen3.5-flash',
          request_id: 'req-1',
          job_id: null,
          palace_id: null,
          created_at: '2026-06-15T08:00:00',
          updated_at: '2026-06-15T08:00:01',
        },
      ],
    } as never)
    vi.spyOn(aiLogsApi, 'getAiCallLogApi').mockResolvedValue({
      id: 'log-1',
      feature: 'AI 知识点拆分',
      operation: 'mindmap_ai_split',
      status: 'success',
      provider: 'qwen',
      base_url: 'https://dashscope.example/v1',
      model: 'qwen3.5-flash',
      request_id: 'req-1',
      job_id: null,
      palace_id: null,
      created_at: '2026-06-15T08:00:00',
      updated_at: '2026-06-15T08:00:01',
      request_payload: { hello: 'world' },
      response_payload: { ok: true },
      error_payload: {},
      prompt_text: 'Reply with OK.',
      response_text: 'OK',
      input_artifacts: [],
    } as never)

    render(
      <MemoryRouter initialEntries={['/profile?tab=observability']}>
        <Routes>
          <Route path="/profile" element={<ProfileAiConfigPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('AI 知识点拆分')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: '查看详情' }))

    await waitFor(() => {
      expect(screen.getByText('AI 调用详情')).toBeTruthy()
      expect(screen.getByText('Prompt')).toBeTruthy()
      expect(screen.getByText('Response Payload')).toBeTruthy()
    })
  })

  it('tracks pending provider key clearing and allows undo', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)

    render(
      <MemoryRouter initialEntries={['/profile?tab=access']}>
        <Routes><Route path="/profile" element={<ProfileAiConfigPage />} /></Routes>
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByText('DashScope')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '清空密钥' }))
    expect(screen.getByRole('button', { name: '保存并清空密钥' })).toBeTruthy()
    expect(screen.getByPlaceholderText('保存后将清空')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '撤销清空' }))
    expect(screen.queryByRole('button', { name: '保存并清空密钥' })).toBeNull()
  })

  it('confirms provider clearing and sends an explicit empty key', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)
    const updateSpy = vi.spyOn(profileApi, 'updateAiModelScenariosApi').mockResolvedValue(baseResponse as never)

    render(
      <MemoryRouter initialEntries={['/profile?tab=access']}>
        <Routes><Route path="/profile" element={<ProfileAiConfigPage />} /></Routes>
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByRole('button', { name: '清空密钥' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '清空密钥' }))
    fireEvent.click(screen.getByRole('button', { name: '保存并清空密钥' }))

    await waitFor(() => {
      expect(nativeDialog.appConfirm).toHaveBeenCalledWith(
        expect.stringContaining('DashScope'),
        expect.objectContaining({ title: '清空 Provider 密钥', tone: 'danger' }),
      )
      expect(updateSpy).toHaveBeenCalledWith({
        provider_updates: { dashscope: { api_key: '', base_url: 'https://dashscope.example/v1' } },
      })
    })
  })

  it('confirms and disables every AI key in one request', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)
    const updateSpy = vi.spyOn(profileApi, 'updateAiModelScenariosApi').mockResolvedValue(baseResponse as never)

    render(
      <MemoryRouter initialEntries={['/profile?tab=access']}>
        <Routes><Route path="/profile" element={<ProfileAiConfigPage />} /></Routes>
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByRole('button', { name: '停用全部 AI' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '停用全部 AI' }))

    await waitFor(() => {
      expect(nativeDialog.appConfirm).toHaveBeenCalledWith(
        expect.stringContaining('环境变量'),
        expect.objectContaining({ title: '停用全部 AI', tone: 'danger' }),
      )
      expect(updateSpy).toHaveBeenCalledWith({ clear_all_api_keys: true })
    })
  })

  it('opens model creation and edit forms in a dialog', async () => {
    vi.spyOn(profileApi, 'getAiModelScenariosApi').mockResolvedValue(baseResponse as never)
    vi.spyOn(aiLogsApi, 'listAiCallLogsApi').mockResolvedValue({ items: [] } as never)

    render(
      <MemoryRouter initialEntries={['/profile?tab=models']}>
        <Routes><Route path="/profile" element={<ProfileAiConfigPage />} /></Routes>
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByRole('button', { name: '新增模型' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '新增模型' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('模型 key 相同时会覆盖目录元数据，不会修改场景绑定。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    fireEvent.click(screen.getAllByRole('button', { name: '编辑目录' })[0])
    expect((screen.getByLabelText('本地模型 ID') as HTMLInputElement).value).toBe('qwen3.5-flash')
  })

})
