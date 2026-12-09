export type FreestyleRatingShortcut = 1 | 2 | 3 | 4

export function getFreestyleRatingShortcut(key: string): FreestyleRatingShortcut | null {
  switch (key) {
    case '1':
      return 1
    case '2':
      return 2
    case '3':
      return 3
    case '4':
      return 4
    default:
      return null
  }
}

/** Queue removal is not a memory rating. 5 arms it, then confirms. */
export function isFreestyleRemoveFromQueueShortcut(key: string) {
  return key === '5'
}
