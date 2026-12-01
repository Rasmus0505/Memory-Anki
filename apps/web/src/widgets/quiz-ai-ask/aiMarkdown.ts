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
