import '@/styles/english-dictation.css'
import '@/styles/english-shadow.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { History, LoaderCircle, Star } from 'lucide-react'
import type { EnglishPracticeAttempt } from '@/shared/api/contracts'
import {
  getEnglishCourseApi,
  listEnglishAttemptsApi,
  listEnglishHardSentencesApi,
  setEnglishHardSentenceApi,
  updateEnglishShadowProgressApi,
} from '@/modules/english/domain/english-entity/api'
import { resumeIndex } from '@/modules/english/domain/english-shadow/flow'
import {
  nextEnglishPracticeMode,
  type EnglishPracticeMode,
  type EnglishShadowSettings,
  type EnglishShadowTextMode,
} from '@/modules/settings/public'
import { cn } from '@/shared/lib/utils'
import { DictationFlash, DictationPageMessage } from '../english-dictation/components/DictationOverlays'
import { DictationMask } from '../english-dictation/components/DictationMask'
import { useDictationSettings } from '../english-dictation/useDictationSettings'
import { useRouteActiveRef, useRouteResidency } from '@/shared/routing/RouteResidency'
import { ShadowHeader, ShadowStrip } from './components/ShadowChrome'
import { ShadowDeck } from './components/ShadowDeck'
import { ShadowHelp, ShadowHistory, ShadowSummary } from './components/ShadowOverlays'
import { itemKey, itemsFromCourse, itemsFromHardBook, type ShadowItem } from './shadowTypes'
import { useShadowSpeak, type SpeakTarget } from './useShadowSpeak'

export type ShadowSource = { kind: 'course'; courseId: number } | { kind: 'drill' }

interface Props {
  source: ShadowSource
  /** sentence to open on (switching from dictation keeps the place) */
  initialIndex?: number | null
  practiceMode?: EnglishPracticeMode
  /** switch practice mode (Tab or the tabs) on the given sentence */
  onPickMode?: (mode: EnglishPracticeMode, sentenceIndex: number) => void
}

interface Deck {
  title: string
  items: ShadowItem[]
  startIndex: number
  passed: Set<string>
  hard: Set<string>
}

const TEXT_ORDER: EnglishShadowTextMode[] = ['show', 'after', 'hide']
const TEXT_LABEL: Record<EnglishShadowTextMode, string> = { show: '字幕常显', after: '录过一遍才显示字幕', hide: '字幕隐藏' }

export function speakTargetOf(item: ShadowItem): SpeakTarget {
  return {
    key: item.key,
    courseId: item.courseId,
    sentenceIndex: item.sentenceIndex,
    url: item.mediaUrl,
    startMs: item.startMs,
    endMs: item.endMs,
  }
}

export function EnglishShadowPage({ source, initialIndex, practiceMode = 'shadow', onPickMode }: Props) {
  const navigate = useNavigate()
  const [deck, setDeck] = useState<Deck | null>(null)
  const [error, setError] = useState<string | null>(null)
  const backPath = source.kind === 'drill' ? '/english/listening/hard' : '/english/listening'
  const sourceKey = source.kind === 'course' ? `course:${source.courseId}` : 'drill'

  useEffect(() => {
    let cancelled = false
    setDeck(null)
    setError(null)
    const load = async (): Promise<Deck> => {
      if (source.kind === 'course') {
        const course = await getEnglishCourseApi(source.courseId)
        const items = itemsFromCourse(course)
        const passed = new Set(course.progress.shadowPassedIndexes.map((index) => itemKey(course.id, index)))
        const passedIndexes = new Set(course.progress.shadowPassedIndexes)
        const saved = initialIndex ?? course.progress.shadowCurrentIndex
        const startIndex = initialIndex != null
          ? Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1))
          : resumeIndex(items.length, saved, passedIndexes)
        return {
          title: course.title,
          items,
          startIndex,
          passed,
          hard: new Set((course.hardSentenceIndexes || []).map((index) => itemKey(course.id, index))),
        }
      }
      const { items: entries } = await listEnglishHardSentencesApi()
      const items = itemsFromHardBook(entries)
      return { title: '难句本', items, startIndex: 0, passed: new Set(), hard: new Set(items.map((item) => item.key)) }
    }
    load()
      .then((next) => {
        if (!cancelled) setDeck(next)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error && reason.message ? reason.message : '没有加载出来，请稍后再试。')
      })
    return () => {
      cancelled = true
    }
    // initialIndex is read once per source on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey])

  const back = useCallback(() => navigate(backPath), [backPath, navigate])

  if (error) return <DictationPageMessage title="没有加载出来" description={error} onBack={back} />
  if (!deck) {
    return (
      <div className="ed-page ed-page--loading" aria-label="载入中">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    )
  }
  if (deck.items.length === 0) {
    return (
      <DictationPageMessage
        title={source.kind === 'drill' ? '难句本是空的' : '课程里没有句子'}
        description={source.kind === 'drill' ? '练习时点星标收藏句子，或同一句反复跟读，难句会自动进来。' : '请重新导入视频与英文字幕。'}
        onBack={back}
      />
    )
  }
  return (
    <ShadowWorkbench
      key={sourceKey}
      deck={deck}
      source={source}
      onBack={back}
      practiceMode={practiceMode}
      onPickMode={onPickMode}
    />
  )
}

interface WorkbenchProps {
  deck: Deck
  source: ShadowSource
  onBack: () => void
  practiceMode: EnglishPracticeMode
  onPickMode?: (mode: EnglishPracticeMode, sentenceIndex: number) => void
}

function ShadowWorkbench({ deck, source, onBack, practiceMode, onPickMode }: WorkbenchProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const flashTimer = useRef<number | null>(null)
  const showFlash = useCallback((message: string) => {
    if (flashTimer.current != null) window.clearTimeout(flashTimer.current)
    setFlash(message)
    flashTimer.current = window.setTimeout(() => setFlash(null), 1400)
  }, [])

  const courseId = source.kind === 'course' ? source.courseId : 0
  const {
    settings,
    applySettings,
    maskEnabled,
    maskRect,
    toggleMask,
    changeSpeed,
    cycleSpeed,
    setMaskRect,
    previewMaskRect,
  } = useDictationSettings({ courseId, videoRef, showFlash })
  const shadow = settings.shadow
  const speedRef = useRef(settings.stage.playbackSpeed)
  speedRef.current = settings.stage.playbackSpeed

  const [index, setIndex] = useState(deck.startIndex)
  const indexRef = useRef(index)
  const item = deck.items[index] ?? null
  const target = useMemo(() => (item ? speakTargetOf(item) : null), [item])

  const [passed, setPassed] = useState<Set<string>>(deck.passed)
  const [hard, setHard] = useState<Set<string>>(deck.hard)
  const passedRef = useRef(passed)
  passedRef.current = passed
  const [helpOpen, setHelpOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<{ loading: boolean; attempts: EnglishPracticeAttempt[] }>({ loading: false, attempts: [] })
  /** minutes of the finished round; null while practising */
  const [summaryMinutes, setSummaryMinutes] = useState<number | null>(null)
  const summaryOpen = summaryMinutes != null
  const session = useRef({ passed: 0, takes: 0, hardAdded: 0, startedAt: 0 })
  const tookRef = useRef<Set<string>>(new Set())
  const progressTimer = useRef<number | null>(null)

  const persistProgress = useCallback(
    (currentIndex: number, passedKeys: Set<string>) => {
      if (source.kind !== 'course') return
      const indexes = deck.items.filter((entry) => passedKeys.has(entry.key)).map((entry) => entry.sentenceIndex)
      void updateEnglishShadowProgressApi(source.courseId, {
        currentSentenceIndex: currentIndex,
        passedSentenceIndexes: indexes,
      }).catch(() => undefined)
    },
    [deck.items, source],
  )

  const speak = useShadowSpeak({
    videoRef,
    speedRef,
    target,
    onTake: (taken) => {
      session.current.takes += 1
      tookRef.current.add(taken.key)
    },
    onHardAdded: (added) => {
      session.current.hardAdded += 1
      setHard((previous) => new Set(previous).add(added.key))
      showFlash('这句练了好几遍，已收进难句本')
    },
  })
  const speakRef = useRef(speak)
  speakRef.current = speak

  /** Move to a sentence and play its original once — the one automatic step. */
  const enter = useCallback(
    (next: number) => {
      const entry = deck.items[next]
      if (!entry) return
      indexRef.current = next
      setIndex(next)
      setHistoryOpen(false)
      if (progressTimer.current != null) window.clearTimeout(progressTimer.current)
      progressTimer.current = window.setTimeout(() => persistProgress(entry.sentenceIndex, passedRef.current), 900)
      void speakRef.current.playOriginal(speakTargetOf(entry))
    },
    [deck.items, persistProgress],
  )

  // Opening the desk plays the first sentence (a click brought us here, so autoplay is allowed).
  useEffect(() => {
    session.current.startedAt = Date.now()
    const entry = deck.items[indexRef.current]
    if (entry) void speakRef.current.playOriginal(speakTargetOf(entry))
    return () => {
      if (progressTimer.current != null) window.clearTimeout(progressTimer.current)
      if (flashTimer.current != null) window.clearTimeout(flashTimer.current)
    }
  }, [deck.items])

  const goNext = useCallback(() => {
    const current = deck.items[indexRef.current]
    if (!current) return
    speakRef.current.stop()
    if (tookRef.current.has(current.key) && !passedRef.current.has(current.key)) {
      session.current.passed += 1
      const next = new Set(passedRef.current).add(current.key)
      passedRef.current = next
      setPassed(next)
      persistProgress(Math.min(current.sentenceIndex + 1, deck.items.length - 1), next)
    }
    if (indexRef.current >= deck.items.length - 1) {
      setSummaryMinutes((Date.now() - session.current.startedAt) / 60000)
      return
    }
    enter(indexRef.current + 1)
  }, [deck.items, enter, persistProgress])

  const goPrev = useCallback(() => {
    if (indexRef.current > 0) enter(indexRef.current - 1)
  }, [enter])

  const saveShadow = useCallback(
    (next: EnglishShadowSettings) => applySettings({ ...settings, shadow: next }),
    [applySettings, settings],
  )

  const cycleText = useCallback(() => {
    const text = TEXT_ORDER[(TEXT_ORDER.indexOf(shadow.text) + 1) % TEXT_ORDER.length]
    saveShadow({ ...shadow, text })
    showFlash(TEXT_LABEL[text])
  }, [saveShadow, shadow, showFlash])

  const toggleTranslation = useCallback(() => {
    saveShadow({ ...shadow, translation: !shadow.translation })
  }, [saveShadow, shadow])

  const toggleHard = useCallback(() => {
    if (!item) return
    const starred = !hard.has(item.key)
    setHard((previous) => {
      const next = new Set(previous)
      if (starred) next.add(item.key)
      else next.delete(item.key)
      return next
    })
    showFlash(starred ? '已收进难句本' : '已移出难句本')
    void setEnglishHardSentenceApi(item.courseId, item.sentenceIndex, starred).catch(() => undefined)
  }, [hard, item, showFlash])

  const openHistory = useCallback(() => {
    if (!item) return
    speakRef.current.stop()
    setHistoryOpen(true)
    setHistory({ loading: true, attempts: [] })
    listEnglishAttemptsApi(item.courseId, item.sentenceIndex)
      .then(({ attempts }) => setHistory({ loading: false, attempts }))
      .catch(() => setHistory({ loading: false, attempts: [] }))
  }, [item])

  const pickMode = useCallback(
    (mode: EnglishPracticeMode) => {
      if (!onPickMode || !item) return
      speakRef.current.stop()
      onPickMode(mode, item.sentenceIndex)
    },
    [item, onPickMode],
  )

  const openHelp = useCallback(() => {
    speakRef.current.stop()
    setHelpOpen(true)
  }, [])

  const restart = useCallback(() => {
    setSummaryMinutes(null)
    session.current = { passed: 0, takes: 0, hardAdded: 0, startedAt: Date.now() }
    tookRef.current = new Set()
    enter(0)
  }, [enter])

  // ── keyboard ────────────────────────────────────────────────────────────────
  const handlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  handlerRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || helpOpen || historyOpen || summaryOpen) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
    const consume = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    const live = speakRef.current
    // While a take is running only Space (its release) matters.
    if (live.recording && event.code !== 'Space') {
      consume()
      return
    }
    switch (event.code) {
      case 'Space':
        consume()
        if (!event.repeat) void live.pressRecord()
        return
      case 'KeyJ':
        consume()
        if (!event.repeat) live.toggleOriginal()
        return
      case 'KeyK':
        consume()
        if (!event.repeat) live.toggleMine()
        return
      case 'Enter':
      case 'NumpadEnter':
      case 'ArrowRight':
        consume()
        if (!event.repeat) goNext()
        return
      case 'ArrowLeft':
        consume()
        if (!event.repeat) goPrev()
        return
      case 'KeyS':
        consume()
        toggleHard()
        return
      case 'KeyH':
        consume()
        openHistory()
        return
      case 'KeyT':
        consume()
        cycleText()
        return
      case 'KeyC':
        consume()
        toggleTranslation()
        return
      case 'Backquote':
        consume()
        toggleMask()
        return
      case 'Equal':
      case 'NumpadAdd':
      case 'PageUp':
        consume()
        changeSpeed(1)
        return
      case 'Minus':
      case 'NumpadSubtract':
      case 'PageDown':
        consume()
        changeSpeed(-1)
        return
      case 'Tab':
        if (!onPickMode) return
        consume()
        pickMode(nextEnglishPracticeMode(practiceMode))
        return
      case 'Escape':
        consume()
        live.stop()
        return
      case 'Slash':
      case 'F1':
        consume()
        openHelp()
        return
    }
  }

  const routeActiveRef = useRouteActiveRef()
  const { isActive: routeActive } = useRouteResidency()

  useEffect(() => {
    if (!routeActive) speakRef.current.stop()
  }, [routeActive])

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return
      handlerRef.current(event)
    }
    const up = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return
      if (event.code === 'Space') speakRef.current.releaseRecord()
    }
    // A window blur mid-hold (alt-tab) never delivers the keyup.
    const blur = () => speakRef.current.releaseRecord()
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
    }
  }, [routeActiveRef])

  if (!item) return null
  const revealed = shadow.text === 'show' || (shadow.text === 'after' && Boolean(speak.latest))
  const words = item.textEn.split(/\s+/).filter(Boolean)
  const starred = hard.has(item.key)
  const isLast = index >= deck.items.length - 1

  return (
    <div
      className="ed-page sh-page"
      data-sounding={speak.sounding ?? undefined}
      data-recording={speak.recording || undefined}
      data-testid="english-shadow-workbench"
    >
      <div className="ed-page__ambient" aria-hidden />
      <ShadowHeader
        title={source.kind === 'drill' ? item.courseTitle : deck.title}
        eyebrow={source.kind === 'drill' ? '难句重练' : '跟读'}
        position={index + 1}
        total={deck.items.length}
        done={passed.size}
        practiceMode={practiceMode}
        onBack={onBack}
        onPickMode={onPickMode ? pickMode : undefined}
        onHelp={openHelp}
      />

      <main className="sh-axis">
        <div className="sh-video">
          <video
            ref={videoRef}
            src={item.mediaUrl}
            preload="auto"
            playsInline
            className="sh-video__el"
            aria-label="原视频"
          />
          {maskEnabled ? (
            <DictationMask
              rect={maskRect}
              blur={settings.stage.mask.blur}
              opacity={settings.stage.mask.opacity}
              isPlaying={speak.sounding === 'original'}
              onChange={previewMaskRect}
              onCommit={setMaskRect}
            />
          ) : null}
        </div>

        <section className="sh-line" aria-label="本句">
          <div className="sh-line__text">
            {revealed ? (
              <p className="sh-sentence" lang="en">{item.textEn}</p>
            ) : (
              <button
                type="button"
                className="sh-sentence sh-sentence--veiled"
                onClick={cycleText}
                aria-label="字幕已隐藏，点按切换（T）"
              >
                {words.map((word, position) => (
                  <span key={position} style={{ width: `${Math.min(9, Math.max(1.2, word.length * 0.55))}em` }} />
                ))}
              </button>
            )}
            {item.textZh ? (
              <button
                type="button"
                className={cn('sh-zh', !shadow.translation && 'is-veiled')}
                onClick={toggleTranslation}
                aria-label={shadow.translation ? '隐藏译文（C）' : '显示译文（C）'}
              >
                {shadow.translation ? item.textZh : '轻触显示译文'}
              </button>
            ) : null}
          </div>
          <div className="sh-line__tools">
            <button
              type="button"
              className={cn('sh-tool', starred && 'is-on')}
              onClick={toggleHard}
              aria-pressed={starred}
              aria-label={starred ? '移出难句本（S）' : '收进难句本（S）'}
              title={starred ? '移出难句本 · S' : '收进难句本 · S'}
            >
              <Star className="size-4" fill={starred ? 'currentColor' : 'none'} />
            </button>
            <button type="button" className="sh-tool" onClick={openHistory} aria-label="本句录音档案（H）" title="本句录音档案 · H">
              <History className="size-4" />
            </button>
          </div>
        </section>

        <ShadowDeck
          className="sh-deck"
          speak={speak}
          speed={settings.stage.playbackSpeed}
          onCycleSpeed={cycleSpeed}
          canPrev={index > 0}
          onPrev={goPrev}
          onNext={goNext}
          nextLabel={isLast ? '完成' : '下一句'}
        />
      </main>

      <ShadowStrip items={deck.items} index={index} passed={passed} hard={hard} onJump={enter} />

      <ShadowHelp open={helpOpen} settings={shadow} onChange={saveShadow} onClose={() => setHelpOpen(false)} />
      <ShadowHistory
        open={historyOpen}
        loading={history.loading}
        attempts={history.attempts}
        engine={speak.engine}
        onClose={() => setHistoryOpen(false)}
      />
      <ShadowSummary
        open={summaryOpen}
        passed={session.current.passed}
        takes={session.current.takes}
        minutes={summaryMinutes ?? 0}
        hardAdded={session.current.hardAdded}
        onRestart={restart}
        onBack={onBack}
      />
      <DictationFlash message={flash} />
    </div>
  )
}

export default EnglishShadowPage
