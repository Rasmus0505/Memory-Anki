import {
  BookCheck,
  BookOpen,
  ListChecks,
  ChartNoAxesCombined,
  FolderTree,
  FileOutput,
  Languages,
  LayoutDashboard,
  Shuffle,
} from 'lucide-react'
import {
  preloadEnglishPracticeHubPage,
  preloadEnglishWorkspacePage,
  preloadExportPage,
  preloadExamPage,
  preloadFreestylePage,
  preloadFreestyleQuizPage,
  preloadKnowledgePage,
  preloadDashboardPage,
  preloadPalaceListPage,
  preloadPalaceShelfPage,
  preloadPalaceEditPage,
  preloadPracticeRoutes,
  preloadProgressPage,
} from '@/app/router/appRoutes'
// 路径归属规则统一由 routeManifest 派生（新增路由请在 manifest 登记）。
import { createNavSectionMatcher, type NavSectionKey } from '@/shared/routing/routeManifest'

export type { NavSectionKey }

export interface NavSectionDefinition {
  key: NavSectionKey
  to: string
  label: string
  icon: typeof LayoutDashboard
  rememberLastVisited: boolean
  matches: (pathname: string) => boolean
  /**
   * Paths whose visits are remembered under this entry, beyond `matches`.
   * Kept separate so the highlight/shell matcher stays one section per path.
   */
  rememberMatches?: (pathname: string) => boolean
  warmup?: () => void
}

export const navSections: NavSectionDefinition[] = [
  {
    key: 'freestyle-quiz',
    to: '/freestyle/quiz',
    label: '刷题流',
    icon: ListChecks,
    rememberLastVisited: false,
    matches: createNavSectionMatcher('freestyle-quiz'),
    warmup: () => {
      void preloadFreestyleQuizPage()
    },
  },
  {
    key: 'freestyle',
    to: '/freestyle',
    label: '随心',
    icon: Shuffle,
    // Restore last freestyle/practice URL when switching back from another section.
    // Clicking 随心 again while already active still returns to /freestyle (section root).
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
    label: '知识',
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
    key: 'english-practice',
    to: '/english/practice',
    label: '英语刷题流',
    icon: BookCheck,
    rememberLastVisited: true,
    matches: createNavSectionMatcher('english-practice'),
    warmup: () => {
      void preloadEnglishPracticeHubPage()
    },
  },
  {
    key: 'english',
    to: '/english/listening',
    label: '英语',
    icon: Languages,
    rememberLastVisited: true,
    matches: createNavSectionMatcher('english'),
    warmup: () => {
      void preloadEnglishWorkspacePage()
    },
  },
  {
    key: 'knowledge',
    to: '/palaces/new',
    label: '创建',
    icon: FolderTree,
    // Remember the last create/edit/quiz URL when leaving this section.
    // Clicking 创建 again while already active returns to /palaces/new for a fresh draft.
    rememberLastVisited: true,
    matches: createNavSectionMatcher('knowledge'),
    warmup: () => {
      void preloadPalaceEditPage()
    },
  },
  {
    key: 'progress',
    to: '/dashboard',
    label: '进度',
    icon: ChartNoAxesCombined,
    rememberLastVisited: true,
    matches: createNavSectionMatcher('progress'),
    warmup: () => {
      void preloadDashboardPage()
      void preloadProgressPage()
      void preloadExamPage()
    },
  },
  {
    // Utility destination: kept below the study spine, still a first-level entry.
    key: 'export',
    to: '/export',
    label: '复制导出',
    icon: FileOutput,
    rememberLastVisited: false,
    matches: createNavSectionMatcher('export'),
    warmup: () => { void preloadExportPage() },
  },
]
