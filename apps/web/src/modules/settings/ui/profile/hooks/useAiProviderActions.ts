import { useState, type Dispatch, type SetStateAction } from "react";
import type { AiModelSettingsResponse, AiProviderSettings } from "@/shared/api/contracts";
import {
  discoverAiProviderModelsApi,
  updateAiModelScenariosApi,
  type DiscoveredAiModel,
} from "@/modules/settings/domain/preferences-entity/api";
import type { ProviderDraft } from "@/modules/settings/ui/profile/model/ai-workspace";
import { appConfirm } from "@/shared/components/ui/native-dialog";
import { toast } from "@/shared/feedback/toast";

export function useAiProviderActions({ providerDrafts, configurableProviders, setSavingKeys, hydrateState }: {
  providerDrafts: Record<string, ProviderDraft>;
  configurableProviders: AiProviderSettings[];
  setSavingKeys: Dispatch<SetStateAction<Record<string, boolean>>>;
  hydrateState: (response: AiModelSettingsResponse) => void;
}) {
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, DiscoveredAiModel[]>>({});
  const [discoveryErrors, setDiscoveryErrors] = useState<Record<string, string>>({});

  const handleDiscoverModels = async (provider: AiProviderSettings) => {
    setSavingKeys((current) => ({ ...current, [`discover:${provider.key}`]: true }));
    setDiscoveryErrors((current) => ({ ...current, [provider.key]: "" }));
    try {
      const result = await discoverAiProviderModelsApi(provider.key);
      setDiscoveredModels((current) => ({ ...current, [provider.key]: result.items }));
    } catch (err) {
      setDiscoveredModels((current) => { const next = { ...current }; delete next[provider.key]; return next; });
      setDiscoveryErrors((current) => ({ ...current, [provider.key]: err instanceof Error ? err.message : "获取模型列表失败。" }));
    } finally {
      setSavingKeys((current) => ({ ...current, [`discover:${provider.key}`]: false }));
    }
  };

  const handleProviderSave = async (providerKey: string) => {
    setSavingKeys((current) => ({ ...current, [`provider:${providerKey}`]: true }));
    try {
      const draft = providerDrafts[providerKey];
      const provider = configurableProviders.find((item) => item.key === providerKey);
      if (!draft || !provider) return;
      if (
        draft.clearApiKey &&
        !(await appConfirm(
          `确定清空 ${provider.label} 的 API Key 吗？保存后该 Provider 会立即停止工作。`,
          { title: "清空 Provider 密钥", confirmText: "保存并清空", tone: "danger" },
        ))
      ) {
        return;
      }
      const providerPayload: { base_url: string; label?: string; protocol?: "openai" | "gemini"; api_key?: string } = { base_url: draft.baseUrl.trim() };
      if (provider.is_custom) {
        if (!draft.label?.trim()) { toast.error("接入名称不能为空。"); return; }
        providerPayload.label = draft.label.trim();
        providerPayload.protocol = draft.protocol ?? "openai";
      }
      if (draft.clearApiKey) providerPayload.api_key = "";
      else if (draft.apiKeyInput.trim()) providerPayload.api_key = draft.apiKeyInput.trim();
      hydrateState(
        await updateAiModelScenariosApi({
          provider_updates: { [providerKey]: providerPayload },
        }),
      );
      toast.success(`${provider.label} 配置已更新`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存 Provider 配置失败。");
    } finally {
      setSavingKeys((current) => ({ ...current, [`provider:${providerKey}`]: false }));
    }
  };

  const handleCreateProvider = async (draft: ProviderDraft): Promise<boolean> => {
    if (!draft.label?.trim() || !draft.baseUrl.trim()) {
      toast.error("请填写接入名称和 Base URL。");
      return false;
    }
    setSavingKeys((current) => ({ ...current, "provider:create": true }));
    try {
      const key = `custom_${crypto.randomUUID()}`;
      hydrateState(await updateAiModelScenariosApi({ provider_updates: {
        [key]: { label: draft.label.trim(), protocol: draft.protocol ?? "openai", base_url: draft.baseUrl.trim(), api_key: draft.apiKeyInput.trim() },
      } }));
      toast.success("接入已创建");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "创建接入失败。");
      return false;
    } finally {
      setSavingKeys((current) => ({ ...current, "provider:create": false }));
    }
  };

  const handleDeleteProvider = async (provider: AiProviderSettings) => {
    if (!provider.is_custom) return;
    if (!(await appConfirm(`确定删除 ${provider.label}？`, { title: "删除接入", confirmText: "删除", tone: "danger" }))) return;
    setSavingKeys((current) => ({ ...current, [`provider:${provider.key}`]: true }));
    try {
      hydrateState(await updateAiModelScenariosApi({ provider_updates: { [provider.key]: { delete: true } } }));
      toast.success("接入已删除");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除接入失败，请先移除该接入的模型。");
    } finally {
      setSavingKeys((current) => ({ ...current, [`provider:${provider.key}`]: false }));
    }
  };

  return { discoveredModels, discoveryErrors, handleDiscoverModels, handleProviderSave, handleCreateProvider, handleDeleteProvider };
}
