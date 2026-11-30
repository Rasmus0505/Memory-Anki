import { ClipboardCopy, Import } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { EnglishAiPackMode } from '../../domain/english-practice/types'

interface EnglishAiWorkbenchDrawerProps {
  mode: EnglishAiPackMode
  maxDrills: number
  copiedLabel: string
  pasteText: string
  statusMessage: string
  busy: boolean
  onChangeMode: (mode: EnglishAiPackMode) => void
  onChangeMaxDrills: (n: number) => void
  onCopyPack: () => void
  onChangePasteText: (text: string) => void
  onImport: () => void
  onClose: () => void
}

export function EnglishAiWorkbenchDrawer({
  mode,
  maxDrills,
  copiedLabel,
  pasteText,
  statusMessage,
  busy,
  onChangeMode,
  onChangeMaxDrills,
  onCopyPack,
  onChangePasteText,
  onImport,
  onClose,
}: EnglishAiWorkbenchDrawerProps) {
  return (
    <div
      className="shrink-0 border-b border-ai-border/70 bg-ai-surface px-4 py-3.5 shadow-soft"
      data-testid="english-ai-workbench"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ['both', '解析 + R 级补漏题'],
                ['explain_only', '仅专属解析'],
                ['drill_only', '仅补漏题'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeMode(m)}
                className={cn(
                  'min-h-8 rounded-lg border px-2.5 font-medium',
                  mode === m
                    ? 'border-ai-accent bg-ai-accent text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground',
                )}
              >
                {label}
              </button>
            ))}

            {mode !== 'explain_only' ? (
              <div className="ml-2 flex items-center gap-1">
                <span className="text-muted-foreground">题量</span>
                {[3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onChangeMaxDrills(n)}
                    className={cn(
                      'size-7 rounded-md border font-mono text-xs',
                      maxDrills === n
                        ? 'border-ai-accent bg-ai-accent-soft font-semibold text-ai-accent'
                        : 'border-border bg-background text-muted-foreground',
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" disabled={busy} onClick={onCopyPack} className="gap-1.5">
              <ClipboardCopy className="size-3.5" />
              {copiedLabel || '一键复制攻坚包'}
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              收起
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <textarea
            value={pasteText}
            onChange={(e) => onChangePasteText(e.target.value)}
            rows={3}
            placeholder="粘贴外部 AI 返回的 JSON"
            className="flex-1 rounded-xl border border-border bg-background p-2.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            disabled={busy || !pasteText.trim()}
            onClick={onImport}
            className="min-h-11 shrink-0 gap-1.5 sm:self-end"
            data-testid="english-ai-import-btn"
          >
            <Import className="size-4" />
            导入解析与补漏
          </Button>
        </div>
        {statusMessage ? <p className="text-xs font-medium text-ai-accent">{statusMessage}</p> : null}
      </div>
    </div>
  )
}
