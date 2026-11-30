import { useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import {
  EMPTY_CREATE_PROVIDER_DRAFT,
  type ProviderDraft,
} from '@/modules/settings/ui/profile/hooks/useQuizAiSettings'

export function CreateAiProviderDialog({
  open,
  onOpenChange,
  saving,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  saving: boolean
  onSubmit: (draft: ProviderDraft) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<ProviderDraft>(EMPTY_CREATE_PROVIDER_DRAFT)

  const handleSubmit = async () => {
    const ok = await onSubmit(draft)
    if (ok) {
      setDraft(EMPTY_CREATE_PROVIDER_DRAFT)
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>新增服务商</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-provider-label">名称</Label>
            <Input
              id="ai-provider-label"
              value={draft.label}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
              placeholder="例如：中转站"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-provider-protocol">协议</Label>
            <select
              id="ai-provider-protocol"
              value={draft.protocol}
              onChange={(event) =>
                setDraft({ ...draft, protocol: event.target.value as 'openai' | 'gemini' })
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="openai">OpenAI 兼容</option>
              <option value="gemini">Gemini 原生</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-provider-base-url">Base URL</Label>
            <Input
              id="ai-provider-base-url"
              value={draft.baseUrl}
              onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
              placeholder={
                draft.protocol === 'gemini'
                  ? 'https://generativelanguage.googleapis.com/v1beta'
                  : 'https://api.example.com/v1'
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-provider-api-key">API Key</Label>
            <Input
              id="ai-provider-api-key"
              type="password"
              autoComplete="new-password"
              value={draft.apiKeyInput}
              onChange={(event) => setDraft({ ...draft, apiKeyInput: event.target.value })}
              placeholder="sk-..."
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="button"
            disabled={saving || !draft.label.trim() || !draft.baseUrl.trim()}
            onClick={() => void handleSubmit()}
          >
            {saving ? '添加中…' : '添加'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
