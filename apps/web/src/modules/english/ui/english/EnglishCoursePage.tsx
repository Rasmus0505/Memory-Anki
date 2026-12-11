import '@/styles/english-dictation.css'
import '@/styles/english-shadow.css'
import { useCallback, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  readEnglishPracticeSettings,
  writeEnglishPracticeSettings,
  type EnglishPracticeMode,
} from '@/modules/settings/public'
import { EnglishDictationPage } from '@/modules/english/ui/english-dictation/EnglishDictationPage'
import { EnglishShadowPage } from '@/modules/english/ui/english-shadow/EnglishShadowPage'

/**
 * One practice desk per film: 跟读 (speak), 听写 (type) and 混合 (type a sentence, then
 * speak it on the same screen, then the next). Mixed mode lives inside the dictation desk,
 * so the video, the keyboard and the place never reload between the two halves.
 * Tab cycles the three; the choice is remembered.
 */
export default function EnglishCoursePage() {
  const { id } = useParams<{ id: string }>()
  const courseId = Number(id)
  const [mode, setMode] = useState<EnglishPracticeMode>(() => readEnglishPracticeSettings().mode)
  const [handoffIndex, setHandoffIndex] = useState<number | null>(null)

  /** The user chose a practice mode (tab or Tab key): remember it and open it on this sentence. */
  const pickMode = useCallback((next: EnglishPracticeMode, sentenceIndex: number) => {
    setHandoffIndex(sentenceIndex)
    writeEnglishPracticeSettings({ ...readEnglishPracticeSettings(), mode: next })
    setMode(next)
  }, [])

  if (mode === 'shadow') {
    return (
      <EnglishShadowPage
        key={`shadow:${courseId}`}
        source={{ kind: 'course', courseId }}
        initialIndex={handoffIndex}
        practiceMode={mode}
        onPickMode={pickMode}
      />
    )
  }
  return (
    <EnglishDictationPage
      key={`dictation:${courseId}`}
      initialIndex={handoffIndex}
      practiceMode={mode}
      onPickMode={pickMode}
    />
  )
}
