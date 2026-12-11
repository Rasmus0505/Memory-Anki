import type { EnglishCourseDetail, EnglishHardSentence, EnglishVoiceTrack } from '@/shared/api/contracts'
import type { VoiceTrack } from '@/modules/english/domain/english-shadow/voice'

/** One sentence to shadow. A course yields its sentences; the 难句本 yields a cross-film deck. */
export interface ShadowItem {
  key: string
  courseId: number
  courseTitle: string
  sentenceIndex: number
  textEn: string
  textZh: string
  startMs: number
  endMs: number
  mediaUrl: string
}

/** The latest take of a sentence in this sitting (a blob URL, so it replays instantly). */
export interface ShadowTake {
  url: string
  blob: Blob
  track: VoiceTrack
  ms: number
  /** time spent on the sentence before this take, for the study log */
  activeMs: number
  at: number
}

export function itemKey(courseId: number, sentenceIndex: number) {
  return `${courseId}:${sentenceIndex}`
}

export function itemsFromCourse(course: EnglishCourseDetail): ShadowItem[] {
  return course.sentences.map((sentence) => ({
    key: itemKey(course.id, sentence.index),
    courseId: course.id,
    courseTitle: course.title,
    sentenceIndex: sentence.index,
    textEn: sentence.textEn,
    textZh: sentence.textZh,
    startMs: sentence.startMs,
    endMs: sentence.endMs,
    mediaUrl: course.mediaUrl,
  }))
}

export function itemsFromHardBook(entries: EnglishHardSentence[]): ShadowItem[] {
  return entries.map((entry) => ({
    key: itemKey(entry.courseId, entry.sentenceIndex),
    courseId: entry.courseId,
    courseTitle: entry.courseTitle,
    sentenceIndex: entry.sentenceIndex,
    textEn: entry.textEn,
    textZh: entry.textZh,
    startMs: entry.startMs,
    endMs: entry.endMs,
    mediaUrl: entry.mediaUrl,
  }))
}

/** Stored curves come back from the server; older or partial ones lack a duration. */
export function toVoiceTrack(value: EnglishVoiceTrack | null | undefined): VoiceTrack | null {
  if (!value || !Array.isArray(value.env) || value.env.length === 0) return null
  return {
    env: value.env,
    pitch: Array.isArray(value.pitch) ? value.pitch : [],
    ms: typeof value.ms === 'number' && value.ms > 0 ? value.ms : value.env.length * 20,
  }
}
