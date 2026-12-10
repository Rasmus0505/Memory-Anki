export interface EnglishCourseSummary {
  id: number
  title: string
  originalFilename: string
  sentenceCount: number
  completedSentenceCount: number
  shadowPassedCount: number
  shadowCurrentIndex: number
  durationSeconds: number
  status: 'unfinished' | 'completed'
  currentSentenceIndex: number
  updatedAt: string | null
  createdAt: string | null
}
export interface EnglishCourseProgress {
  shadowCurrentIndex: number
  shadowPassedIndexes: number[]
  currentSentenceIndex: number
  completedSentenceIndexes: number[]
  completed: boolean
  updatedAt: string | null
}
export interface EnglishCourseSentence {
  id: number
  index: number
  textEn: string
  textZh: string
  startMs: number
  endMs: number
  tokens: string[]
}
export interface EnglishCourseDetail extends EnglishCourseSummary {
  mediaUrl: string
  sentences: EnglishCourseSentence[]
  progress: EnglishCourseProgress
  /** 难句本里属于本课的句子 */
  hardSentenceIndexes: number[]
  /** 每句累计跟读次数（键为句子序号） */
  takeCounts: Record<string, number>
}
export interface EnglishWorkspaceResponse {
  continueCourse: EnglishCourseSummary | null
  recentCourses: EnglishCourseSummary[]
  stats: { total_courses: number; unfinished_courses: number; completed_courses: number }
  practice: EnglishPracticeStats
}

/** 一条曲线：响度包络 env（0–1）与音高 pitch（相对本人中位数的半音，null 为无声/清音）。 */
export interface EnglishVoiceTrack {
  env: number[]
  pitch: Array<number | null>
  ms?: number
}
export interface EnglishAttemptFeatures {
  mine?: EnglishVoiceTrack
  original?: EnglishVoiceTrack
}
export interface EnglishPracticeAttempt {
  id: number
  courseId: number
  sentenceIndex: number
  mode: 'shadow' | 'dictation'
  rhythm: 'echo' | 'overlap'
  studyDay: string
  createdAt: string | null
  activeMs: number
  takeMs: number
  errors: number
  hints: number
  audioUrl: string | null
  features: EnglishAttemptFeatures
  hardAdded?: boolean
}
export interface EnglishRecordingRef {
  id: number
  audioUrl: string | null
  createdAt: string | null
  features: EnglishAttemptFeatures
}
export interface EnglishHardSentence {
  courseId: number
  courseTitle: string
  mediaUrl: string
  sentenceIndex: number
  textEn: string
  textZh: string
  startMs: number
  endMs: number
  tokens: string[]
  source: 'manual' | 'auto'
  addedAt: string | null
  takeCount: number
  dictationCount: number
  lastPracticedAt: string | null
  firstRecording: EnglishRecordingRef | null
  latestRecording: EnglishRecordingRef | null
}
export interface EnglishPracticeDay { day: string; minutes: number; takes: number; dictations: number }
export interface EnglishPracticeStats {
  today: { day: string; minutes: number; takes: number; dictations: number; sentences: number }
  streakDays: number
  bestStreakDays: number
  practiceDays: number
  totalMinutes: number
  totalTakes: number
  totalDictations: number
  recordingBytes: number
  hardCount: number
  heatmap: EnglishPracticeDay[]
}
export interface EnglishCourseImportResponse { course: EnglishCourseSummary; matchedTranslationCount: number }
