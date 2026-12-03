import DOMPurify from 'dompurify'
import { Marked } from 'marked'

const parser = new Marked({ gfm: true, breaks: true, async: false })

/** AI replies are Markdown; render them as sanitized HTML (no scripts, no inline handlers). */
export function renderAiMarkdown(text: string): string {
  const html = parser.parse(text || '') as string
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'img', 'iframe', 'form', 'input'],
    FORBID_ATTR: ['style'],
  })
}

/** 单行内的 Markdown（加粗、行内代码）→ 安全的 HTML，用在表格单元格、时间线这类小地方。 */
export function renderAiInline(text: string): string {
  const html = parser.parseInline(text || '') as string
  return DOMPurify.sanitize(html, { ALLOWED_TAGS: ['strong', 'em', 'code', 'br'], ALLOWED_ATTR: [] })
}
