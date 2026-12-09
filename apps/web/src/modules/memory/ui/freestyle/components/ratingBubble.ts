import { showMicroBubble } from '@/shared/fx'
import { ratingBubbleCopy, type RatingBubbleInput } from '../model/ratingBubble'

export function showRatingBubble(anchor: Element | null, input: RatingBubbleInput) {
  const copy = ratingBubbleCopy(input)
  showMicroBubble(anchor, {...copy, zone: 'review-rating', placement: 'above', offset: 10, duration: 1050 })
}
