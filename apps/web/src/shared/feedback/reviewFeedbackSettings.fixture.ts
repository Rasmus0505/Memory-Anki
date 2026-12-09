import { sanitizeReviewFeedbackSettings, type ReviewFeedbackSettings } from '@/shared/feedback/reviewFeedbackSettings'

export function createReviewFeedbackSettingsFixture(
  overrides: Partial<ReviewFeedbackSettings> = {},
): ReviewFeedbackSettings {
  return sanitizeReviewFeedbackSettings({...sanitizeReviewFeedbackSettings({}),...overrides })
}
