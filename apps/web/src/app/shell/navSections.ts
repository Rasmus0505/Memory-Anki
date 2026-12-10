import { BookOpen, Layers, ListChecks, Languages, type LucideIcon } from 'lucide-react'
import {
  preloadEnglishPracticeHubPage,
  preloadEnglishWorkspacePage,
  preloadFreestylePage,
  preloadFreestyleQuizPage,
  preloadKnowledgePage,
  preloadPalaceListPage,
  preloadPalaceShelfPage,
  preloadPracticeRoutes,
} from '@/app/router/appRoutes'
// 路径归属规则统一由 routeManifest 派生（新增路由请在 manifest 登记）。
import { createNavSectionMatcher, type NavSectionKey } from '@/shared/routing/routeManifest'

export type { NavSectionKey }

export interface NavSectionDefinition {
  key: NavSectionKey
  to: string
  label: string
  icon: LucideIcon
  rememberLastVisited: boolean
  matches: (pathname: string) => boolean
  rememberMatches?: (pathname: string) => boolean
  warmup?: () => void
}

export const navSections: NavSectionDefinition[] = [
  {
    key: 'freestyle-quiz',
    to: '/freestyle/quiz',
    label: '刷题',
    icon: ListChecks,
    rememberLastVisited: false,
    matches: createNavSectionMatcher('freestyle-quiz'),
    warmup: () => { void preloadFreestyleQuizPage() },
  },
  {
    key: 'freestyle',
    to: '/freestyle',
    label: '刷卡',
    icon: Layers,
    // Restore last freestyle/practice URL when switching back from another section.
    // Clicking 思维导图 again while already active still returns to /freestyle (section root).
    rememberLastVisited: true,
    matches: createNavSectionMatcher('freestyle'),
    rememberMatches: createNavSectionMatcher('freestyle'),
    warmup: () => {
      void preloadFreestylePage()
      preloadPracticeRoutes()
    },
  },
  {
    key: 'palaces',
    to: '/palaces',
    label: '知识库',
    icon: BookOpen,
    rememberLastVisited: true,
    matches: createNavSectionMatcher('palaces'),
    warmup: () => {
      void preloadPalaceShelfPage()
      void preloadPalaceListPage()
      void preloadKnowledgePage()
    },
  },
  {
    key: 'english',
    to: '/english',
    label: '英语',
    icon: Languages,
    rememberLastVisited: true,
    matches: createNavSectionMatcher('english'),
    warmup: () => {
      void preloadEnglishPracticeHubPage()
      void preloadEnglishWorkspacePage()
    },
  },
]
