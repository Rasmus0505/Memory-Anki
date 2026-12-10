import { Suspense } from 'react'
import { Navigate, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { RouteErrorBoundary } from '@/app/providers/RouteErrorBoundary'
import { LoadingState } from '@/shared/components/state-placeholders'
import { lazyWithRetry } from '@/shared/lib/lazyWithRetry'
import { readLastPageHistoryWorkspacePath } from '@/shared/page-history/pageHistoryStore'
import { resolveRouteFallbackTarget } from '@/shared/routing/routeManifest'
import { readLastEnglishZoneTarget } from '@/shared/routing/englishZone'
import { resolveStartupRedirectTarget } from '@/shared/routing/routeRedirects'

export const preloadPalaceViewPage = () => import('@/app/router/PalaceViewPage')
export const preloadPalaceListPage = () => import('@/pages/library/PalaceListPage')
export const preloadPalaceShelfPage = () => import('@/pages/library/PalaceLibraryPage')
/** Immersive freestyle card feed — default /freestyle entry. */
export const preloadFreestylePage = () => import('@/pages/today/CardFlowPage')
export const preloadFreestyleQuizPage = () => import('@/pages/today/FreestyleQuizPage')
export const preloadKnowledgePage = () => import('@/pages/library/KnowledgeLibraryPage')
export const preloadEnglishWorkspacePage = () => import('@/pages/library/EnglishLibraryPage')
export const preloadEnglishCoursePage = () => import('@/pages/library/EnglishCoursePage')
export const preloadEnglishHardBookPage = () => import('@/pages/library/EnglishHardBookPage')
export const preloadEnglishDrillPage = () => import('@/pages/library/EnglishDrillPage')
export const preloadEnglishClozePage = () => import('@/pages/library/EnglishClozePage')
export const preloadEnglishPracticeHubPage = () => import('@/pages/library/EnglishPracticeHubPage')
export const preloadEnglishPracticeSessionPage = () => import('@/pages/library/EnglishPracticeSessionPage')
export const preloadEnglishPracticeReviewPage = () => import('@/pages/library/EnglishPracticeReviewPage')
export const preloadPalaceEditPage = () => import('@/pages/create/PalaceEditorPage')
export const preloadPalaceUnitRatingPage = () => import('@/pages/create/PalaceUnitRatingPage')
export const preloadPalaceQuizPage = () => import('@/pages/create/QuizWorkspacePage')
export const preloadPalaceReviewPage = () => import('@/pages/library/PalaceReviewPage')
export const preloadProfilePage = () => import('@/pages/settings/SettingsOverviewPage')

export function preloadPracticeRoutes() {
  void preloadPalaceEditPage()
  void preloadPalaceViewPage()
  void preloadPalaceQuizPage()
}

const KnowledgePage = lazyWithRetry(preloadKnowledgePage)
const PalaceListPage = lazyWithRetry(preloadPalaceListPage)
const PalaceShelfPage = lazyWithRetry(preloadPalaceShelfPage)
const FreestylePage = lazyWithRetry(preloadFreestylePage)
const FreestyleQuizPage = lazyWithRetry(preloadFreestyleQuizPage)
const EnglishWorkspacePage = lazyWithRetry(preloadEnglishWorkspacePage)
const EnglishCoursePage = lazyWithRetry(preloadEnglishCoursePage)
const EnglishHardBookPage = lazyWithRetry(preloadEnglishHardBookPage)
const EnglishDrillPage = lazyWithRetry(preloadEnglishDrillPage)
const EnglishClozePage = lazyWithRetry(preloadEnglishClozePage)
const EnglishPracticeHubPage = lazyWithRetry(preloadEnglishPracticeHubPage)
const EnglishPracticeSessionPage = lazyWithRetry(preloadEnglishPracticeSessionPage)
const EnglishPracticeReviewPage = lazyWithRetry(preloadEnglishPracticeReviewPage)

const PalaceEditPage = lazyWithRetry(preloadPalaceEditPage)
const PalaceUnitRatingPage = lazyWithRetry(preloadPalaceUnitRatingPage)
const PalaceViewPage = lazyWithRetry(preloadPalaceViewPage)
const PalaceQuizPage = lazyWithRetry(preloadPalaceQuizPage)
const PalaceReviewPage = lazyWithRetry(preloadPalaceReviewPage)
const ProfilePage = lazyWithRetry(preloadProfilePage)
const ProfileFeedbackPage = lazyWithRetry(() => import('@/pages/settings/FeedbackSettingsPage'))
const ProfileAiPage = lazyWithRetry(() => import('@/pages/settings/AiSettingsPage'))
const ProfileBackupsPage = lazyWithRetry(() => import('@/pages/settings/BackupSettingsPage'))
const ProfileGrowthPage = lazyWithRetry(() => import('@/pages/settings/GrowthPage'))
const ProfileEnginePage = lazyWithRetry(() => import('@/pages/settings/LearningEnginePage'))

function RouteFallback() {
  return <LoadingState text="正在加载页面…" />
}

// 路由注册清单与回退规则统一在 @/shared/routing/routeManifest 维护；
// 这里保留 re-export 以维持既有调用方与测试的导入路径。
export { resolveRouteFallbackTarget }

function RouteNotFound({ pathname }: { pathname: string }) {
  const target = resolveRouteFallbackTarget(pathname)
  return <Navigate to={target} replace />
}

export { resolveStartupRedirectTarget }

function StartupRedirect() {
  return <Navigate to={resolveStartupRedirectTarget(readLastPageHistoryWorkspacePath())} replace />
}

export function AppRoutes({ location }: { location?: Location }) {
  if (location) return <AppRouteTable location={location} />
  return <LiveLocationRouteTable />
}

function LiveLocationRouteTable() {
  const location = useLocation()
  return <AppRouteTable location={location} />
}

// 别名路由（下面这些 <Navigate>）正常情况下由 AppRouter 在渲染前解析掉，
// 不会走到这里；保留它们只是给直接渲染 AppRoutes 的测试和兜底用。
function AppRouteTable({ location }: { location: Location }) {
  const fallbackPathname = location.pathname || '/'
  return (
    <Suspense fallback={<RouteFallback />}>
      <RouteErrorBoundary resetKey={fallbackPathname}>
        <Routes location={location}>
          <Route path="/" element={<StartupRedirect />} />
          {/* Retired progress/dashboard/exam routes land on the default quiz flow. */}
          <Route path="/dashboard" element={<Navigate to="/freestyle/quiz" replace />} />
          <Route path="/progress" element={<Navigate to="/freestyle/quiz" replace />} />
          <Route path="/exam" element={<Navigate to="/profile" replace />} />
          <Route path="/growth" element={<Navigate to="/freestyle/quiz" replace />} />
          <Route path="/freestyle" element={<FreestylePage />} />
          <Route path="/freestyle/quiz" element={<FreestyleQuizPage />} />
          {/* 旧随心 / 旧刷题已下线（2026-11-30 新核心正式采用）：旧书签落到新页 */}
          <Route path="/freestyle-legacy" element={<Navigate to="/freestyle" replace />} />
          <Route path="/freestyle/quiz-legacy" element={<Navigate to="/freestyle/quiz" replace />} />
          {/* Retired 随心 2: merged into 随心; old bookmarks land on the single feed. */}
          <Route path="/freestyle-2" element={<Navigate to="/freestyle" replace />} />
          <Route path="/today" element={<Navigate to="/freestyle/quiz" replace />} />
          <Route path="/palaces" element={<PalaceShelfPage />} />
          <Route path="/english" element={<Navigate to={readLastEnglishZoneTarget()} replace />} />
          <Route path="/english/listening" element={<EnglishWorkspacePage />} />
          <Route path="/english/cloze" element={<EnglishClozePage />} />
          <Route path="/english/practice" element={<EnglishPracticeHubPage />} />
          <Route path="/english/practice/review" element={<EnglishPracticeReviewPage />} />
          <Route path="/english/practice/:passageId" element={<EnglishPracticeSessionPage />} />
          <Route path="/english/listening/courses/:id" element={<EnglishCoursePage />} />
          <Route path="/english/listening/hard" element={<EnglishHardBookPage />} />
          <Route path="/english/listening/drill" element={<EnglishDrillPage />} />
          <Route path="/palaces/list" element={<PalaceListPage />} />
          <Route path="/palaces/new" element={<PalaceEditPage />} />
          {/* 保留：若删除此行，/palaces/quiz 会被下面的 /palaces/:id 捕获并落到 NaN 坏页。 */}
          <Route path="/palaces/quiz" element={<Navigate to="/palaces" replace />} />
          <Route path="/palaces/:id" element={<PalaceViewPage />} />
          <Route path="/palaces/:id/review" element={<PalaceReviewPage />} />
          <Route path="/palaces/:id/quiz" element={<PalaceQuizPage />} />
          <Route path="/palaces/:id/edit" element={<PalaceEditPage />} />
          <Route path="/palaces/:id/units" element={<PalaceUnitRatingPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/profile/feedback" element={<ProfileFeedbackPage />} />
          <Route path="/profile/ai" element={<ProfileAiPage />} />
          <Route path="/profile/backups" element={<ProfileBackupsPage />} />
          <Route path="/profile/growth" element={<ProfileGrowthPage />} />
          <Route path="/profile/engine" element={<ProfileEnginePage />} />
          <Route path="*" element={<RouteNotFound pathname={fallbackPathname} />} />
        </Routes>
      </RouteErrorBoundary>
    </Suspense>
  )
}
