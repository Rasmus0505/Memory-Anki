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
 * One practice desk per film: 跟读 (speak) and 听写 (type) share the video, the
 * sentence and the place. Tab flips between them; the choice is remembered.
 */
export default function EnglishCoursePage() {
  const { id } = useParams<{ id: string }>()
  const courseId = Number(id)
  const [mode, setMode] = useState<EnglishPracticeMode>(() => readEnglishPracticeSettings().mode)
  const [handoffIndex, setHandoffIndex] = useState<number | null>(null)

  const switchTo = useCallback((next: EnglishPracticeMode, sentenceIndex: number) => {
    setHandoffIndex(sentenceIndex)
    writeEnglishPracticeSettings({ ...readEnglishPracticeSettings(), mode: next })
    setMode(next)
  }, [])

  if (mode === 'dictation') {
    return (
      <EnglishDictationPage
        key={`dictation:${courseId}`}
        initialIndex={handoffIndex}
        onSwitchMode={(index) => switchTo('shadow', index)}
      />
    )
  }
  return (
    <EnglishShadowPage
      key={`shadow:${courseId}`}
      source={{ kind: 'course', courseId }}
      initialIndex={handoffIndex}
      onSwitchMode={(index) => switchTo('dictation', index)}
    />
  )
}
