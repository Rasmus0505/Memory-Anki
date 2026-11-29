import { toast } from "@/shared/feedback/toast";
import type { DiscoveredAiModel } from "@/modules/settings/domain/preferences-entity/api";
import { useState } from "react";
import { AlertTriangle, Play, Plus, Save, Search, Trash2 } from "lucide-react";
import type { AiProviderSettings } from "@/shared/api/contracts";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/shared/components/ui/dialog";
import { Label } from "@/shared/components/ui/label";
import {
  formatDateTime,
  getConnectionStatusTone,
  type ProviderDraft,
} from "@/modules/settings/ui/profile/model/ai-workspace";
import { cn } from "@/shared/lib/utils";

export function AiWorkspaceProvidersTab({
  providerSearch,
  filteredProviders,
  providerDrafts,
  savingKeys,
  onProviderSearchChange,
  onProviderDraftChange,
  discoveredModels,
  discoveryErrors,
  onDiscoverModels,
  onRegisterDiscoveredModel,
  onProviderSave,
  onCreateProvider,
  onDeleteProvider,
  onProviderTest,
  onClearAllApiKeys,
  onJumpToObservability,
}: {
  discoveredModels: Record<string, DiscoveredAiModel[]>;
  discoveryErrors: Record<string, string>;
  onDiscoverModels: (provider: AiProviderSettings) => Promise<void>;
  onRegisterDiscoveredModel: (provider: AiProviderSettings, model: DiscoveredAiModel) => void;
  providerSearch: string;
  filteredProviders: AiProviderSettings[];
  providerDrafts: Record<string, ProviderDraft>;
  savingKeys: Record<string, boolean>;
  onProviderSearchChange: (value: string) => void;
  onProviderDraftChange: (providerKey: string, draft: ProviderDraft) => void;
  onProviderSave: (providerKey: string) => Promise<void>;
  onCreateProvider: (draft: ProviderDraft) => Promise<boolean>;
  onDeleteProvider: (provider: AiProviderSettings) => Promise<void>;
  onProviderTest: (provider: AiProviderSettings) => Promise<void>;
  onClearAllApiKeys: () => Promise<void>;
  onJumpToObservability: (filters: {
    provider?: string;
    model?: string;
    feature?: string;
    status?: string;
  }) => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState<ProviderDraft>({ label: "", protocol: "openai", baseUrl: "", apiKeyInput: "", clearApiKey: false });
  const createProvider = async () => {
    if (await onCreateProvider(createDraft)) {
      setCreateOpen(false);
      setCreateDraft({ label: "", protocol: "openai", baseUrl: "", apiKeyInput: "", clearApiKey: false });
    }
  };
  return (
    <div className="space-y-4">
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>新增自定义接入</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="new-provider-label">接入名称</Label><Input id="new-provider-label" value={createDraft.label} onChange={(event) => setCreateDraft({ ...createDraft, label: event.target.value })} placeholder="例如：我的中转站" /></div>
            <div className="space-y-1.5"><Label htmlFor="new-provider-protocol">接口协议</Label><select id="new-provider-protocol" value={createDraft.protocol} onChange={(event) => setCreateDraft({ ...createDraft, protocol: event.target.value as "openai" | "gemini" })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option value="openai">OpenAI 兼容</option><option value="gemini">Gemini 原生</option></select></div>
            <div className="space-y-1.5"><Label htmlFor="new-provider-base">Base URL</Label><Input id="new-provider-base" value={createDraft.baseUrl} onChange={(event) => setCreateDraft({ ...createDraft, baseUrl: event.target.value })} placeholder="https://api.example.com/v1" /></div>
            <div className="space-y-1.5"><Label htmlFor="new-provider-key">API Key</Label><Input id="new-provider-key" type="password" autoComplete="new-password" value={createDraft.apiKeyInput} onChange={(event) => setCreateDraft({ ...createDraft, apiKeyInput: event.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>取消</Button><Button onClick={() => void createProvider()} disabled={Boolean(savingKeys["provider:create"]) || !createDraft.label?.trim() || !createDraft.baseUrl.trim()}>{savingKeys["provider:create"] ? "创建中…" : "创建接入"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Card className="border-destructive/40 bg-destructive/5">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div>
              <p className="font-medium">需要临时停用站内全部 AI？</p>
              <p className="text-sm text-muted-foreground">
                清空所有 Provider 与旧版 AI 分卡密钥，显式空值会覆盖环境变量。
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void onClearAllApiKeys()}
            disabled={Boolean(savingKeys["providers:clear-all"])}
          >
            {savingKeys["providers:clear-all"] ? "正在停用…" : "停用全部 AI"}
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="relative min-w-65 flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={providerSearch}
              onChange={(event) => onProviderSearchChange(event.target.value)}
              placeholder="搜索 Provider、最近使用模型…"
              className="pl-9"
            />
          </div>
          <Button onClick={() => setCreateOpen(true)}><Plus className="mr-2 size-4" />新增接入</Button>
        </CardContent>
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {filteredProviders.map((provider) => {
          const draft = providerDrafts[provider.key] ?? {
            label: provider.label,
            protocol: provider.protocol ?? "openai",
            baseUrl: provider.base_url,
            apiKeyInput: "",
            clearApiKey: false,
          };
          const isSaving = Boolean(savingKeys[`provider:${provider.key}`]);
          const isDirty =
            (provider.is_custom && ((draft.label ?? "").trim() !== provider.label || draft.protocol !== (provider.protocol ?? "openai"))) ||
            draft.baseUrl.trim() !== provider.base_url ||
            draft.clearApiKey ||
            draft.apiKeyInput.trim().length > 0;
          return (
            <Card
              key={provider.key}
              className={cn("border", getConnectionStatusTone(provider))}
            >
              <CardHeader className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">{provider.label}</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground">
                      当前密钥：
                      {provider.has_api_key ? provider.api_key_masked : "未配置"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary">
                      {provider.model_count ?? 0} 个模型
                    </Badge>
                    <Badge
                      variant={
                        provider.last_status === "error"
                          ? "destructive"
                          : "outline"
                      }
                    >
                      {provider.last_status === "error" ? "最近失败" : "连接状态"}
                    </Badge>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 text-xs text-muted-foreground md:grid-cols-2">
                  <div>最近调用：{formatDateTime(provider.last_called_at)}</div>
                  <div>最近成功：{formatDateTime(provider.last_success_at)}</div>
                  <div>最近失败：{formatDateTime(provider.last_error_at)}</div>
                  <div>最近模型：{provider.last_model ?? "暂无"}</div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {provider.is_custom ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5"><Label htmlFor={`provider-label-${provider.key}`}>接入名称</Label><Input id={`provider-label-${provider.key}`} value={draft.label ?? ""} onChange={(event) => onProviderDraftChange(provider.key, { ...draft, label: event.target.value })} /></div>
                    <div className="space-y-1.5"><Label htmlFor={`provider-protocol-${provider.key}`}>接口协议</Label><select id={`provider-protocol-${provider.key}`} value={draft.protocol} onChange={(event) => onProviderDraftChange(provider.key, { ...draft, protocol: event.target.value as "openai" | "gemini" })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option value="openai">OpenAI 兼容</option><option value="gemini">Gemini 原生</option></select></div>
                  </div>
                ) : null}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`provider-base-${provider.key}`}>Base URL</Label>
                    <Input
                      id={`provider-base-${provider.key}`}
                      value={draft.baseUrl}
                      onChange={(event) =>
                        onProviderDraftChange(provider.key, {
                          ...draft,
                          baseUrl: event.target.value,
                        })
                      }
                    />
                    <div className="text-xs text-muted-foreground">
                      来源：{provider.base_url_source ?? "default"}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`provider-key-${provider.key}`}>API Key</Label>
                    <Input
                      id={`provider-key-${provider.key}`}
                      type="password"
                      value={draft.apiKeyInput}
                      placeholder={
                        draft.clearApiKey
                          ? "保存后将清空"
                          : provider.api_key_masked || "输入新密钥即可更新"
                      }
                      className={draft.clearApiKey ? "border-destructive" : undefined}
                      onChange={(event) =>
                        onProviderDraftChange(provider.key, {
                          ...draft,
                          apiKeyInput: event.target.value,
                          clearApiKey: false,
                        })
                      }
                    />
                    <div className="text-xs text-muted-foreground">
                      来源：{provider.api_key_source ?? "default"}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={Boolean(savingKeys[`discover:${provider.key}`]) || isDirty} title={isDirty ? "请先保存接入配置" : undefined} onClick={() => void onDiscoverModels(provider)}>{savingKeys[`discover:${provider.key}`] ? "获取中…" : "获取模型列表"}</Button>
                  {provider.is_custom ? <Button type="button" size="sm" variant="destructive" disabled={isSaving || (provider.model_count ?? 0) > 0} title={(provider.model_count ?? 0) > 0 ? "请先删除该接入的模型" : undefined} onClick={() => void onDeleteProvider(provider)}><Trash2 className="mr-2 size-4" />删除接入</Button> : null}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void onProviderSave(provider.key)}
                    disabled={isSaving || !isDirty}
                  >
                    <Save className="mr-2 size-4" />
                    {isSaving
                      ? "保存中..."
                      : draft.clearApiKey
                        ? "保存并清空密钥"
                        : "保存 Provider 配置"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void onProviderTest(provider)}
                  >
                    <Play className="mr-2 size-4" />
                    测试连接
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      onJumpToObservability({
                        provider: provider.key,
                        status: "error",
                      })
                    }
                  >
                    查看最近错误
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={draft.clearApiKey ? "secondary" : "outline"}
                    onClick={() =>
                      onProviderDraftChange(provider.key, {
                        ...draft,
                        apiKeyInput: "",
                        clearApiKey: !draft.clearApiKey,
                      })
                    }
                  >
                    <Trash2 className="mr-2 size-4" />
                    {draft.clearApiKey ? "撤销清空" : "清空密钥"}
                  </Button>
                </div>
                {discoveryErrors[provider.key] ? <p role="alert" className="text-sm text-destructive">{discoveryErrors[provider.key]}</p> : null}
                {discoveredModels[provider.key] ? (
                  <div className="max-h-72 space-y-2 overflow-y-auto rounded-md border p-3">
                    {discoveredModels[provider.key].length === 0 ? <p className="text-sm text-muted-foreground">该接入未返回可用模型。</p> : discoveredModels[provider.key].map((model) => (
                      <div key={model.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0">
                        <div className="min-w-0"><p className="text-sm font-medium">{model.display_name || model.id}</p><code className="break-all text-xs text-muted-foreground">{model.id}</code></div>
                        <div className="flex gap-2"><Button type="button" size="sm" variant="ghost" aria-label={`复制模型 ID ${model.id}`} onClick={() => void navigator.clipboard.writeText(model.id).then(() => toast.success("模型 ID 已复制")).catch(() => toast.error("复制失败，请手动复制模型 ID"))}>复制 ID</Button><Button type="button" size="sm" variant="outline" aria-label={`注册模型 ${model.id}`} onClick={() => onRegisterDiscoveredModel(provider, model)}>注册模型</Button></div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
