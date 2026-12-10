import '@/styles/english-dictation.css'
import '@/styles/english-shadow.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AudioLines, Check, Headphones, LoaderCircle, Mic, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import type { EnglishPracticeAttempt } from '@/shared/api/contracts'
import {
  getEnglishCourseApi,
  listEnglishAttemptsApi,
  listEnglishHardSentencesApi,
  recordEnglishAttemptApi,
  setEnglishHardSentenceApi,
  updateEnglishShadowProgressApi,
} from '@/modules/english/domain/english-entity/api'
import { resumeIndex, type ShadowFlow } from '@/modules/english/domain/english-shadow/flow'
import type { EnglishShadowSettings, EnglishShadowTextMode } from '@/modules/settings/public'
import { DictationFlash, DictationPageMessage } from '../english-dictation/components/DictationOverlays'
import { DictationMask } from '../english-dictation/components/DictationMask'
import { useDictationSettings } from '../english-dictation/useDictationSettings'
import { useRouteActiveRef, useRouteResidency } from '@/shared/routing/RouteResidency'
import { ShadowHeader, ShadowStrip } from './components/ShadowChrome'
import { ShadowFocus } from './components/ShadowFocus'
import { ShadowHelp, ShadowHistory, ShadowKeyLine, ShadowSummary } from './components/ShadowOverlays'
import { itemKey, itemsFromCourse, itemsFromHardBook, type ShadowItem, type ShadowTake } from './shadowTypes'
import { useShadowLoop } from './useShadowLoop'

export type ShadowSource = { kind: 'course'; courseId: number } | { kind: 'drill' }

interface Props {
  source: ShadowSource
  /** sentence to open on (switching from dictation keeps the place) */
  initialIndex?: number | null
  onSwitchMode?: (sentenceIndex: number) => void
}

interface Deck {
  title: string
  items: ShadowItem[]
  startIndex: number
  passed: Set<string>
  hard: Set<string>
  takeCounts: Record<string, number>
}

const TEXT_ORDER: EnglishShadowTextMode[] = ['show', 'after', 'hide']
const TEXT_LABEL: Record<EnglishShadowTextMode, string> = { show: '字幕常显', after: '录过一遍才显示字幕', hide: '字幕隐藏' }

export function EnglishShadowPage({ source, initialIndex, onSwitchMode }: Props) {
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
        const takeCounts: Record<string, number> = {}
        Object.entries(course.takeCounts || {}).forEach(([index, count]) => {
          takeCounts[itemKey(course.id, Number(index))] = count
        })
        return {
          title: course.title,
          items,
          startIndex,
          passed,
          hard: new Set((course.hardSentenceIndexes || []).map((index) => itemKey(course.id, index))),
          takeCounts,
        }
      }
      const { items: entries } = await listEnglishHardSentencesApi()
      const takeCounts: Record<string, number> = {}
      entries.forEach((entry) => {
        takeCounts[itemKey(entry.courseId, entry.sentenceIndex)] = entry.takeCount
      })
      const items = itemsFromHardBook(entries)
      return { title: '难句本', items, startIndex: 0, passed: new Set(), hard: new Set(items.map((item) => item.key)), takeCounts }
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
        description={source.kind === 'drill' ? '练习时按 S 收藏句子，或同一句反复跟读，难句会自动进来。' : '请重新导入视频与英文字幕。'}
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
      onSwitchMode={onSwitchMode}
    />
  )
}

interface WorkbenchProps {
  deck: Deck
  source: ShadowSource
  onBack: () => void
  onSwitchMode?: (sentenceIndex: number) => void
}

function ShadowWorkbench({ deck, source, onBack, onSwitchMode }: WorkbenchProps) {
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
    setMaskRect,
    previewMaskRect,
  } = useDictationSettings({ courseId, videoRef, showFlash })
  const shadow = settings.shadow
  const flowRef = useRef<ShadowFlow>({ gear: shadow.gear, rhythm: shadow.rhythm })
  flowRef.current = { gear: shadow.gear, rhythm: shadow.rhythm }
  const speedRef = useRef(settings.stage.playbackSpeed)
  speedRef.current = settings.stage.playbackSpeed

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
  const uploadFailed = useRef(false)
  const progressTimer = useRef<number | null>(null)

  const persistProgress = useCallback(
    (currentIndex: number, passedKeys: Set<string>) => {
      if (source.kind !== 'course') return
      const indexes = deck.items.filter((item) => passedKeys.has(item.key)).map((item) => item.sentenceIndex)
      void updateEnglishShadowProgressApi(source.courseId, {
        currentSentenceIndex: currentIndex,
        passedSentenceIndexes: indexes,
      }).catch(() => undefined)
    },
    [deck.items, source],
  )

  const persistTake = useCallback((item: ShadowItem, take: ShadowTake) => {
    session.current.takes += 1
    recordEnglishAttemptApi({
      courseId: item.courseId,
      sentenceIndex: item.sentenceIndex,
      mode: 'shadow',
      rhythm: take.rhythm,
      activeMs: take.activeMs,
      takeMs: take.ms,
      features: { mine: take.track, original: take.original ?? undefined },
      audio: take.blob,
    })
      .then((attempt) => {
        if (attempt.hardAdded) {
          session.current.hardAdded += 1
          setHard((previous) => new Set(previous).add(item.key))
          showFlash('这句练了好几遍，已收进难句本')
        }
      })
      .catch(() => {
        if (uploadFailed.current) return
        uploadFailed.current = true
        toast.error('录音没有存上（本次练习仍可回放），请检查后端是否在运行。')
      })
  }, [showFlash])

  const onPassed = useCallback(
    (item: ShadowItem, hadTake: boolean) => {
      if (!hadTake || passedRef.current.has(item.key)) return
      session.current.passed += 1
      const next = new Set(passedRef.current).add(item.key)
      passedRef.current = next
      setPassed(next)
      persistProgress(Math.min(item.sentenceIndex + 1, deck.items.length - 1), next)
    },
    [deck.items.length, persistProgress],
  )

  const onIndexChange = useCallback(
    (item: ShadowItem) => {
      setHistoryOpen(false)
      if (progressTimer.current != null) window.clearTimeout(progressTimer.current)
      progressTimer.current = window.setTimeout(() => persistProgress(item.sentenceIndex, passedRef.current), 900)
    },
    [persistProgress],
  )

  const onFinished = useCallback(() => setSummaryMinutes((Date.now() - session.current.startedAt) / 60000), [])

  const loop = useShadowLoop({
    items: deck.items,
    initialIndex: deck.startIndex,
    videoRef,
    flowRef,
    speedRef,
    persistTake,
    onPassed,
    onIndexChange,
    onFinished,
  })
  const { item, phase, engine } = loop

  useEffect(() => {
    session.current.startedAt = Date.now()
    return () => {
      if (progressTimer.current != null) window.clearTimeout(progressTimer.current)
      if (flashTimer.current != null) window.clearTimeout(flashTimer.current)
    }
  }, [])

  const saveShadow = useCallback(
    (next: EnglishShadowSettings) => applySettings({ ...settings, shadow: next }),
    [applySettings, settings],
  )

  const toggleGear = useCallback(() => {
    const gear = shadow.gear === 'auto' ? 'manual' : 'auto'
    saveShadow({ ...shadow, gear })
    showFlash(gear === 'auto' ? '自动挡' : '手动挡')
  }, [saveShadow, shadow, showFlash])

  const toggleRhythm = useCallback(() => {
    const rhythm = shadow.rhythm === 'echo' ? 'overlap' : 'echo'
    saveShadow({ ...shadow, rhythm })
    showFlash(rhythm === 'overlap' ? '同步跟说 · 请戴耳机' : '听完再说')
  }, [saveShadow, shadow, showFlash])

  const cycleText = useCallback(() => {
    const text = TEXT_ORDER[(TEXT_ORDER.indexOf(shadow.text) + 1) % TEXT_ORDER.length]
    saveShadow({ ...shadow, text })
    showFlash(TEXT_LABEL[text])
  }, [saveShadow, shadow, showFlash])

  const toggleHard = useCallback(() => {
    if (!item) return
    const starred = !hard.has(item.key)
    setHard((previous) => {
      const next = new Set(previous)
      if (starred) next.add(item.key)
      else next.delete(item.key)
      return next
    })
    void setEnglishHardSentenceApi(item.courseId, item.sentenceIndex, starred).catch(() => undefined)
  }, [hard, item])

  const openHistory = useCallback(() => {
    if (!item) return
    loop.hold()
    setHistoryOpen(true)
    setHistory({ loading: true, attempts: [] })
    listEnglishAttemptsApi(item.courseId, item.sentenceIndex)
      .then(({ attempts }) => setHistory({ loading: false, attempts }))
      .catch(() => setHistory({ loading: false, attempts: [] }))
  }, [item, loop])

  const switchMode = useCallback(() => {
    if (!onSwitchMode || !item) return
    loop.hold()
    onSwitchMode(item.sentenceIndex)
  }, [item, loop, onSwitchMode])

  const restart = useCallback(() => {
    setSummaryMinutes(null)
    session.current = { passed: 0, takes: 0, hardAdded: 0, startedAt: Date.now() }
    loop.jump(0)
  }, [loop])

  // ── keyboard ────────────────────────────────────────────────────────────────
  const loopRef = useRef(loop)
  loopRef.current = loop
  const handlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  handlerRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || helpOpen || historyOpen || summaryOpen) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
    const code = event.code
    const consume = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (!loop.armed && ['Space', 'Enter', 'KeyJ', 'NumpadEnter'].includes(code)) {
      consume()
      if (!event.repeat) loop.arm()
      return
    }
    switch (code) {
      case 'Space':
        consume()
        if (!event.repeat) loop.spaceDown()
        return
      case 'KeyJ':
        consume()
        loop.listen()
        return
      case 'KeyK':
        consume()
        loop.hearMine()
        return
      case 'KeyL':
        consume()
        loop.compare()
        return
      case 'Enter':
      case 'NumpadEnter':
        consume()
        if (!event.repeat) loop.passNow()
        return
      case 'KeyR':
        consume()
        loop.redo()
        return
      case 'ArrowLeft':
        consume()
        loop.go(-1)
        return
      case 'ArrowRight':
        consume()
        loop.go(1)
        return
      case 'KeyS':
        consume()
        toggleHard()
        return
      case 'KeyH':
        consume()
        openHistory()
        return
      case 'KeyA':
      case 'F3':
        consume()
        toggleGear()
        return
      case 'KeyO':
        consume()
        toggleRhythm()
        return
      case 'KeyT':
        consume()
        cycleText()
        return
      case 'KeyC':
        consume()
        saveShadow({ ...shadow, translation: !shadow.translation })
        return
      case 'Backquote':
        consume()
        toggleMask()
        return
      case 'PageUp':
        consume()
        changeSpeed(1)
        return
      case 'PageDown':
        consume()
        changeSpeed(-1)
        return
      case 'Tab':
        if (!onSwitchMode) return
        consume()
        switchMode()
        return
      case 'Escape':
        consume()
        loop.hold()
        return
      case 'Slash':
      case 'F1':
        consume()
        loop.hold()
        setHelpOpen(true)
        return
    }
  }

  const routeActiveRef = useRouteActiveRef()
  const { isActive: routeActive } = useRouteResidency()

  useEffect(() => {
    if (!routeActive) loopRef.current.hold()
  }, [routeActive])

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return
      handlerRef.current(event)
    }
    const up = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return
      if (event.code === 'Space') loopRef.current.spaceUp()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [routeActiveRef])

  if (!item) return null
  const sessionTakes = loop.takes[item.key] ?? []
  const latest = sessionTakes.at(-1)
  const takeCount = (deck.takeCounts[item.key] ?? 0) + sessionTakes.length
  const position = loop.index + 1

  return (
    <div className="ed-page sh-page" data-phase={phase} data-testid="english-shadow-workbench">
      <div className="ed-page__ambient" aria-hidden />
      <ShadowHeader
        title={source.kind === 'drill' ? item.courseTitle : deck.title}
        eyebrow={source.kind === 'drill' ? '难句重练' : '跟读'}
        position={position}
        total={deck.items.length}
        done={passed.size}
        gear={shadow.gear}
        rhythm={shadow.rhythm}
        speed={settings.stage.playbackSpeed}
        canSwitchMode={Boolean(onSwitchMode)}
        onBack={onBack}
        onSwitchMode={switchMode}
        onToggleGear={toggleGear}
        onToggleRhythm={toggleRhythm}
        onHelp={() => {
          loop.hold()
          setHelpOpen(true)
        }}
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
              isPlaying={phase === 'listening'}
              onChange={previewMaskRect}
              onCommit={setMaskRect}
            />
          ) : null}
        </div>

        <ShadowFocus
          item={item}
          engine={engine}
          phase={phase}
          gear={shadow.gear}
          armed={loop.armed}
          micStatus={loop.micStatus}
          sounding={loop.sounding}
          progressRef={loop.progressRef}
          original={loop.originals[item.key] ?? latest?.original ?? null}
          mine={latest?.track ?? null}
          takeCount={takeCount}
          sessionTakeCount={sessionTakes.length}
          starred={hard.has(item.key)}
          textMode={shadow.text}
          showTranslation={shadow.translation}
          decideKey={loop.decideKey}
          nothingHeard={loop.nothingHeard}
          onArm={loop.arm}
        />

        <ShadowKeyLine onMore={() => setHelpOpen(true)} />
        <div className="sh-touchbar" aria-label="跟读操作">
          <button type="button" onClick={loop.listen}>
            <Headphones className="size-4" />
            原声
          </button>
          <button
            type="button"
            className="is-rec"
            onPointerDown={(event) => {
              event.preventDefault()
              loop.spaceDown()
            }}
            onPointerUp={loop.spaceUp}
            onPointerCancel={loop.spaceUp}
            onContextMenu={(event) => event.preventDefault()}
          >
            <Mic className="size-4" />
            录音
          </button>
          <button type="button" onClick={loop.hearMine}>
            <AudioLines className="size-4" />
            我的
          </button>
          <button type="button" onClick={loop.redo}>
            <RotateCcw className="size-4" />
            重来
          </button>
          <button type="button" onClick={loop.passNow}>
            <Check className="size-4" />
            过
          </button>
        </div>
      </main>

      <ShadowStrip items={deck.items} index={loop.index} passed={passed} hard={hard} onJump={loop.jump} />

      <ShadowHelp open={helpOpen} settings={shadow} onChange={saveShadow} onClose={() => setHelpOpen(false)} />
      <ShadowHistory
        open={historyOpen}
        loading={history.loading}
        attempts={history.attempts}
        engine={engine}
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
