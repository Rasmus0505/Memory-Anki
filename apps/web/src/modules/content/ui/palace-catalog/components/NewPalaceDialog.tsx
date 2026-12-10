import { useState } from 'react'
import { LayoutTemplate } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { createPalaceApi } from '@/modules/content/domain/palace-entity/api'
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { toast } from '@/shared/feedback/toast'
import { PalaceTemplateDialog } from '@/modules/content/ui/palace-edit/components/PalaceTemplateDialog'
import { PalaceCreateSetup } from './PalaceCreateSetup'

/**
 * 「＋新建宫殿」：在知识库里弹出，不离开当前页面；建好直接进编辑。
 * 从模板创建是这里的次要入口。
 */
export function NewPalaceDialog({ open, onOpenChange, subjectId }: { open: boolean; onOpenChange: (open: boolean) => void; subjectId?: number | null }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)

  const create = async (options: { title: string; subjectIds: number[] }) => {
    setBusy(true)
    try {
      const created = await createPalaceApi({ title: options.title, subject_ids: options.subjectIds, description: '', pegs: [] })
      onOpenChange(false)
      navigate(`/palaces/${created.id as number}/edit`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '创建宫殿失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-xl overflow-hidden p-0">
          <DialogHeader>
            <div><DialogTitle>新建宫殿</DialogTitle></div>
            <DialogClose onClick={() => onOpenChange(false)} />
          </DialogHeader>
          {open ? (
            <div className="max-h-[75vh] overflow-y-auto">
              <PalaceCreateSetup bare busy={busy} onCreate={create} initialSubjectIds={subjectId ? [subjectId] : []} />
              <div className="-mt-2 flex justify-center pb-5">
                <button
                  type="button"
                  onClick={() => { onOpenChange(false); setTemplateOpen(true) }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <LayoutTemplate className="size-3.5" />或者从模板创建
                </button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
      <PalaceTemplateDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        onCreated={(palaceId) => navigate(`/palaces/${palaceId}/edit`)}
      />
    </>
  )
}
