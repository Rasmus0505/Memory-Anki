import { Suspense } from 'react'
import { Navigate, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { RouteErrorBoundary } from '@/app/providers/RouteErrorBoundary'
import { InsightsPageLoading } from '@/pages/insights/InsightsPageLoading'
import { ProgressWorkspaceLayout } from '@/pages/progress/ProgressWorkspaceLayout'
import { LoadingState } from '@/shared/components/state-placeholders'
import { lazyWithRetry } from '@/shared/lib/lazyWithRetry'
import { readLastPageHistoryWorkspacePath } from '@/shared/page-history/pageHistoryStore'
import { resolveRouteFallbackTarget } from '@/shared/routing/routeManifest'

export const preloadPalaceViewPage = () => import('@/app/router/PalaceViewPage')
export const preloadDashboardPage = () => import('@/pages/insights/InsightsPage')
export const preloadPalaceListPage = () => import('@/pages/library/PalaceListPage')
export const preloadPalaceShelfPage = () => import('@/pages/library/PalaceLibraryPage')
/** Immersive freestyle card feed — default /freestyle entry. */
export const preloadFreestylePage = () => import('@/pages/today/CardFlowPage')
const preloadLegacyFreestylePage = () => import('@/pages/today/ImmersiveFreestylePage')
export const preloadFreestyleQuizPage = () => import('@/pages/today/FreestyleQuizPage')
const preloadLegacyFreestyleQuizPage = () => import('@/pages/today/LegacyFreestyleQuizPage')
export const preloadKnowledgePage = () => import('@/pages/library/KnowledgeLibraryPage')
export const preloadExamPage = () => import('@/pages/exam/ExamWarRoomPage')
export const preloadProgressPage = () => import('@/pages/progress/ProgressPage')
export const preloadEnglishWorkspacePage = () => import('@/pages/library/EnglishLibraryPage')
export const preloadEnglishCoursePage = () => import('@/pages/library/EnglishCoursePage')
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
const DashboardPage = lazyWithRetry(preloadDashboardPage)
const PalaceListPage = lazyWithRetry(preloadPalaceListPage)
const PalaceShelfPage = lazyWithRetry(preloadPalaceShelfPage)
const FreestylePage = lazyWithRetry(preloadFreestylePage)
const LegacyFreestylePage = lazyWithRetry(preloadLegacyFreestylePage)
const FreestyleQuizPage = lazyWithRetry(preloadFreestyleQuizPage)
const LegacyFreestyleQuizPage = lazyWithRetry(preloadLegacyFreestyleQuizPage)
const ExamPage = lazyWithRetry(preloadExamPage)
const ProgressPage = lazyWithRetry(preloadProgressPage)
const EnglishWorkspacePage = lazyWithRetry(preloadEnglishWorkspacePage)
const EnglishCoursePage = lazyWithRetry(preloadEnglishCoursePage)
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
const ProfileBackupsPage = lazyWithRetry(
  () => import('@/pages/settings/BackupSettingsPage'),
)
const DevTokensPage = lazyWithRetry(() => import('@/app/dev/DevTokensPage'))

function RouteFallback({ pathname }: { pathname: string }) {
  if (pathname === '/dashboard') return <InsightsPageLoading />
  return <LoadingState text="正在加载页面…" />
}

// 路由注册清单与回退规则统一在 @/shared/routing/routeManifest 维护；
// 这里保留 re-export 以维持既有调用方与测试的导入路径。
export { resolveRouteFallbackTarget }

function RouteNotFound({ pathname }: { pathname: string }) {
  const target = resolveRouteFallbackTarget(pathname)
  return <Navigate to={target} replace />
}

export function resolveStartupRedirectTarget(lastWorkspacePath: string | null) {
  const pathname = lastWorkspacePath?.split(/[?#]/, 1)[0]
  return pathname && pathname !== '/' ? lastWorkspacePath : '/freestyle/quiz'
}

function StartupRedirect() {
  return <Navigate to={resolveStartupRedirectTarget(readLastPageHistoryWorkspacePath())} replace />
}

export function AppRoutes({ location }: { location?: Location }) {
  // A resident route always passes its own stored location. In that case the
  // route table must NOT read the router's live location: `useLocation`
  // subscribes the caller to every navigation, which re-rendered each hidden
  // resident page's entire subtree on every route change. Only the non-resident
  // path (no `location` prop) needs the live value.
  if (location) return <AppRouteTable location={location} />
  return <LiveLocationRouteTable />
}

function LiveLocationRouteTable() {
  const location = useLocation()
  return <AppRouteTable location={location} />
}

function AppRouteTable({ location }: { location: Location }) {
  const fallbackPathname = location.pathname || '/'
  return (
    <Suspense fallback={<RouteFallback pathname={fallbackPathname} />}>
      <RouteErrorBoundary resetKey={fallbackPathname}>
        <Routes location={location}>
          <Route path="/" element={<StartupRedirect />} />
          <Route element={<ProgressWorkspaceLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/exam" element={<ExamPage />} />
          </Route>
          {/* Retired growth page: old bookmarks and remembered insight URLs land on the insight hub. */}
          <Route path="/growth" element={<Navigate to="/dashboard" replace />} />
          <Route path="/freestyle" element={<FreestylePage />} />
          <Route path="/freestyle-legacy" element={<LegacyFreestylePage />} />
          <Route path="/freestyle/quiz" element={<FreestyleQuizPage />} />
          <Route path="/freestyle/quiz-legacy" element={<LegacyFreestyleQuizPage />} />
          {/* Retired 随心 2: merged into 随心; old bookmarks land on the single feed. */}
          <Route path="/freestyle-2" element={<Navigate to="/freestyle" replace />} />
          {/* Retired 今日工作台: keep bookmarks on the insight hub, not /freestyle. */}
          <Route path="/today" element={<Navigate to="/dashboard" replace />} />
          <Route path="/palaces" element={<PalaceShelfPage />} />
          <Route path="/english" element={<Navigate to="/english/listening" replace />} />
          <Route path="/english/listening" element={<EnglishWorkspacePage />} />
          <Route path="/english/cloze" element={<EnglishClozePage />} />
          <Route path="/english/practice" element={<EnglishPracticeHubPage />} />
          <Route path="/english/practice/review" element={<EnglishPracticeReviewPage />} />
          <Route path="/english/practice/:passageId" element={<EnglishPracticeSessionPage />} />
          <Route path="/english/listening/courses/:id" element={<EnglishCoursePage />} />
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
          {import.meta.env.DEV ? <Route path="/dev/tokens" element={<DevTokensPage />} /> : null}
          <Route path="*" element={<RouteNotFound pathname={fallbackPathname} />} />
        </Routes>
      </RouteErrorBoundary>
    </Suspense>
  )
}
