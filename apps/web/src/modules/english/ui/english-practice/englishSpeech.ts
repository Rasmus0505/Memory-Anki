/** Safe browser English TTS helper for post-grading passage and sentence playback. */
export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function stopEnglishSpeech(): void {
  if (!isSpeechSupported()) return
  try {
    window.speechSynthesis.cancel()
  } catch {
    // Ignore browser speech synthesis cancel errors.
  }
}

export function speakEnglishText(text: string, onEnd?: () => void): boolean {
  if (!isSpeechSupported() || !text.trim()) return false
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-US'
    utterance.rate = 0.96
    utterance.onend = () => onEnd?.()
    utterance.onerror = () => onEnd?.()
    window.speechSynthesis.speak(utterance)
    return true
  } catch {
    return false
  }
}
