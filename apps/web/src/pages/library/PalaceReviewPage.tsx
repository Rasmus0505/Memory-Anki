import { Navigate, useParams } from 'react-router-dom'

/** 书架「复习这个宫殿」：进随心刷卡，只看这个宫殿（没到期的可提前复习）。 */
export default function PalaceReviewPage() {
  const palaceId = Number(useParams().id)
  if (!Number.isSafeInteger(palaceId) || palaceId <= 0) {
    return <Navigate to="/palaces" replace />
  }
  return <Navigate to={`/freestyle?palaceId=${palaceId}`} replace />
}
