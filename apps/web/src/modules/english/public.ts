import { lazy } from 'react'

export * from './domain/english-entity/api'
export * from './ui/english-shell'
export const EnglishClozePage = lazy(() => import('./ui/english/EnglishClozePage'))
export const EnglishCoursePage = lazy(() => import('./ui/english/EnglishCoursePage'))
export const EnglishDrillPage = lazy(() => import('./ui/english/EnglishDrillPage'))
export const EnglishHardBookPage = lazy(() => import('./ui/english-shadow/EnglishHardBookPage'))
export const EnglishWorkspacePage = lazy(() => import('./ui/english/EnglishWorkspacePage'))
export const EnglishPracticeHubView = lazy(() => import('./ui/english-practice/EnglishPracticeHubView'))
export const EnglishPracticeStageView = lazy(() => import('./ui/english-practice/EnglishPracticeStageView'))
export const EnglishPracticeReviewView = lazy(() => import('./ui/english-practice/EnglishPracticeReviewView'))
