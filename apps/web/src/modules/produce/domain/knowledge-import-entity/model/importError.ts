export function formatKnowledgeImportError(message: string | null | undefined): string {
  const normalized = (message || '').trim()
  return normalized || '识别失败，请稍后重试。'
}
