import { useEffect, useState } from 'react'
import { Calendar, Save } from 'lucide-react'
import { request } from '@/shared/api/http'
import { toast } from '@/shared/feedback/toast'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'

interface ExamSettingsPayload {
  exam_name: string
  exam_date: string | null
  subject_ids: number[]
  sprint_mode: boolean
  review_end_date: string | null
  intensive_from: string | null
}

export function ExamSettingsCard() {
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [examName, setExamName] = useState('')
  const [examDate, setExamDate] = useState('')
  const [sprintMode, setSprintMode] = useState(false)
  const [reviewEndDate, setReviewEndDate] = useState('')
  const [intensiveFrom, setIntensiveFrom] = useState('')

  useEffect(() => {
    let active = true
    void request<ExamSettingsPayload>('/exam/settings')
      .then((data) => {
        if (!active) return
        setExamName(data.exam_name ?? '')
        setExamDate(data.exam_date ?? '')
        setSprintMode(Boolean(data.sprint_mode))
        setReviewEndDate(data.review_end_date ?? '')
        setIntensiveFrom(data.intensive_from ?? '')
        setLoaded(true)
      })
      .catch(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      await request<ExamSettingsPayload>('/exam/settings', {
        method: 'PUT',
        body: JSON.stringify({
          exam_name: examName,
          exam_date: examDate || null,
          sprint_mode: sprintMode,
          review_end_date: reviewEndDate || null,
          intensive_from: intensiveFrom || null,
        }),
      })
      toast.success('考试日期与冲刺设置已保存')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '考试设置保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[17px] tracking-[0.01em]">
          <Calendar className="size-4 text-muted-foreground" />
          考试日期与考前冲刺
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="max-w-[68ch] text-sm text-muted-foreground">
          排期引擎会读取这里的考试日期与冲刺设置，考前自动压缩过长间隔并在加密期内拉回复习单元。
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">考试名称</span>
            <Input
              value={examName}
              maxLength={80}
              disabled={!loaded}
              placeholder="例如：考研"
              onChange={(event) => setExamName(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">考试日期</span>
            <Input
              type="date"
              value={examDate}
              disabled={!loaded}
              onChange={(event) => setExamDate(event.target.value)}
            />
          </label>
        </div>
        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={sprintMode}
            disabled={!loaded}
            onChange={(event) => setSprintMode(event.target.checked)}
            className="size-4 accent-primary"
          />
          <span>开启考前冲刺排期（限制复习间隔不超过剩余天数）</span>
        </label>
        {sprintMode ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">纯复习加密开始日</span>
              <Input
                type="date"
                value={intensiveFrom}
                disabled={!loaded}
                onChange={(event) => setIntensiveFrom(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">复习收尾日</span>
              <Input
                type="date"
                value={reviewEndDate}
                disabled={!loaded}
                onChange={(event) => setReviewEndDate(event.target.value)}
              />
            </label>
          </div>
        ) : null}
        <div>
          <Button
            type="button"
            size="sm"
            disabled={!loaded}
            loading={saving}
            loadingText="保存中"
            onClick={() => void handleSave()}
          >
            <Save className="size-4" />
            保存考试设置
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
