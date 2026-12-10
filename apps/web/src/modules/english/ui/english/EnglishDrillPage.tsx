import '@/styles/english-dictation.css'
import '@/styles/english-shadow.css'
import { EnglishShadowPage } from '@/modules/english/ui/english-shadow/EnglishShadowPage'

/** 难句重练: the hard-sentence book as one cross-film shadowing deck. */
export default function EnglishDrillPage() {
  return <EnglishShadowPage source={{ kind: 'drill' }} />
}
