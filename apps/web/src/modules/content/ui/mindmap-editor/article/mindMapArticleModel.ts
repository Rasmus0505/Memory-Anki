import type {
  MindMapDoc,
  MindMapDocNode,
  MindMapEditorState,
} from '@/shared/api/contracts'
import {
  collectMindMapBranchScope,
  getMindMapMarkColor,
  getMindMapNodeStoredText,
  getMindMapNodeText,
  getMindMapNodeUid,
  isMindMapQuestionCard,
  normalizeMindMapDocument,
} from '@/modules/content/domain/mindmap-document-entity'
import {
  hasHighlightMarkup,
  hasMindMapRichMarkup,
  stripMindMapHtml,
} from '@/shared/lib/mindmapRichText'
import type { MindMapCountBadge, MindMapNodeProgress } from '@/shared/ui/mindmap-canvas/adapter'

export type ArticleFontScale = 'compact' | 'comfortable' | 'large'

export type ArticleNodePresentation =
  | 'title'
  | 'section'
  | 'subsection'
  | 'lead'
  | 'paragraph'
  | 'bullet'

export interface ArticleStatusChip {
  text: string
  tone: 'danger' | 'success' | 'warning' | 'info' | 'neutral'
  style: 'filled' | 'outline'
}

export interface ArticleMasteryInfo {
  status: string
  manualLabel?: string | null
  masteryScore?: number | null
}

export interface MindMapArticleNode {
  uid: string
  depth: number
  parentUid: string | null
  siblingIndex: number
  displayNumber: string | null
  plainText: string
  storedText: string
  isRichText: boolean
  hasYellowHighlight: boolean
  noteLines: string[]
  markColor: string | null
  isQuestionCard: boolean
  revealState?: 'hidden' | 'placeholder' | 'revealed'
  highlighted: boolean
  outlined: boolean
  muted: boolean
  statusChips: ArticleStatusChip[]
  countBadges: MindMapCountBadge[]
  progress: MindMapNodeProgress | null
  mastery?: ArticleMasteryInfo
  presentation: ArticleNodePresentation
  descendantCount: number
  children: MindMapArticleNode[]
}

export interface MindMapArticleTocItem {
  uid: string
  title: string
  number: string | null
  depth: 1 | 2
  descendantCount: number
  highlighted: boolean
  hasHighlightInSubtree: boolean
}

export interface MindMapArticleModel {
  root: MindMapArticleNode
  tocItems: MindMapArticleTocItem[]
  collapsibleUids: string[]
  ancestorMap: Record<string, string[]>
  nodeByUid: Record<string, MindMapArticleNode>
  totalNodeCount: number
  totalCharCount: number
  sectionCount: number
}

export interface BuildMindMapArticleOptions {
  scopeBranchUid?: string | null
  revealMap?: Record<string, 'hidden' | 'placeholder' | 'revealed'>
  highlightedNodeUids?: readonly string[]
  outlinedNodeUids?: readonly string[]
  mutedNodeUids?: readonly string[]
  statusChipsByNodeUid?: Record<string, ArticleStatusChip[]>
  countBadgeByNodeUid?: Record<string, MindMapCountBadge[]>
  nodeProgressByNodeUid?: Record<string, MindMapNodeProgress>
  masteryByNodeUid?: Record<string, ArticleMasteryInfo>
}

const EXISTING_SECTION_PREFIX_RE =
  /^(?:第[一二三四五六七八九十百千\d]+[章篇节讲部单元]|[一二三四五六七八九十百]+[、.．\s]|[(（][一二三四五六七八九十\d]+[)）]|\d+[.、．)）\s])/

const SENTENCE_PUNCT_RE = /[。！？；;：:]/

function hasExistingSectionPrefix(text: string): boolean {
  return EXISTING_SECTION_PREFIX_RE.test(text.trim())
}

function formatSectionNumber(index: number): string {
  const num = index + 1
  return num < 10 ? `0${num}` : String(num)
}

function splitNoteLines(value: unknown): string[] {
  const plain = stripMindMapHtml(value)
  if (!plain) return []
  return plain
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function resolvePresentation(
  depth: number,
  hasChildren: boolean,
  plainText: string,
): ArticleNodePresentation {
  if (depth === 0) return 'title'
  if (depth === 1) return 'section'
  if (depth === 2) {
    if (hasChildren) return 'subsection'
    if (plainText.length >= 26 || plainText.includes('\n') || SENTENCE_PUNCT_RE.test(plainText)) {
      return 'paragraph'
    }
    return 'bullet'
  }
  if (hasChildren) return 'lead'
  if (
    plainText.length >= 28 ||
    plainText.includes('\n') ||
    (plainText.length >= 20 && SENTENCE_PUNCT_RE.test(plainText))
  ) {
    return 'paragraph'
  }
  return 'bullet'
}

export function buildMindMapArticleModel(
  editorDoc: MindMapEditorState['editor_doc'],
  options: BuildMindMapArticleOptions = {},
): MindMapArticleModel {
  const doc = normalizeMindMapDocument(editorDoc) as MindMapDoc
  const keepUids = options.scopeBranchUid
    ? collectMindMapBranchScope(doc, options.scopeBranchUid)?.keepUids ?? null
    : null
  const highlightedSet = new Set(options.highlightedNodeUids ?? [])
  const outlinedSet = new Set(options.outlinedNodeUids ?? [])
  const mutedSet = new Set(options.mutedNodeUids ?? [])
  const tocItems: MindMapArticleTocItem[] = []
  const collapsibleUids: string[] = []
  const ancestorMap: Record<string, string[]> = {}
  const nodeByUid: Record<string, MindMapArticleNode> = {}
  let totalNodeCount = 0
  let totalCharCount = 0

  const walk = (
    rawNode: MindMapDocNode,
    parentUid: string | null,
    depth: number,
    siblingIndex: number,
    indexPath: number[],
    ancestors: string[],
  ): MindMapArticleNode | null => {
    const uid = getMindMapNodeUid(rawNode, indexPath.join('-') || 'root')
    const revealState = options.revealMap?.[uid]
    if (revealState === 'hidden') return null

    const plainText = getMindMapNodeText(rawNode) || (depth === 0 ? '未命名导图' : '未命名知识点')
    const storedText = getMindMapNodeStoredText(rawNode)
    const hasYellowHighlight = hasHighlightMarkup(storedText)
    const isRichText = hasYellowHighlight || hasMindMapRichMarkup(storedText)
    const noteLines = splitNoteLines(rawNode.data?.note)
    const markColor = options.revealMap ? null : getMindMapMarkColor(rawNode)
    const isQuestionCard = isMindMapQuestionCard(rawNode)
    const hostChips = options.statusChipsByNodeUid?.[uid] ?? []
    const statusChips: ArticleStatusChip[] = [
      ...(isQuestionCard
        ? [{ text: '题', tone: 'info' as const, style: 'outline' as const }]
        : []),
      ...hostChips,
    ]
    const countBadges = (options.countBadgeByNodeUid?.[uid] ?? []).filter(
      (badge) => Boolean(badge.text && badge.text.trim()),
    )
    const progress = options.nodeProgressByNodeUid?.[uid] ?? null
    const mastery = options.masteryByNodeUid?.[uid]

    const rawChildren = Array.isArray(rawNode.children) ? rawNode.children : []
    const children: MindMapArticleNode[] = []
    let descendantCount = 0
    const nextAncestors = [...ancestors, uid]

    rawChildren.forEach((child, childIndex) => {
      const childPath = [...indexPath, childIndex]
      if (keepUids) {
        const childUid = getMindMapNodeUid(child, childPath.join('-') || 'root')
        if (!keepUids.has(childUid)) return
      }
      const builtChild = walk(child, uid, depth + 1, children.length, childPath, nextAncestors)
      if (!builtChild) return
      children.push(builtChild)
      descendantCount += 1 + builtChild.descendantCount
    })

    const hasChildren = children.length > 0
    const presentation = resolvePresentation(depth, hasChildren, plainText)
    const displayNumber =
      depth === 1 && !hasExistingSectionPrefix(plainText)
        ? formatSectionNumber(siblingIndex)
        : null

    const articleNode: MindMapArticleNode = {
      uid,
      depth,
      parentUid,
      siblingIndex,
      displayNumber,
      plainText,
      storedText,
      isRichText,
      hasYellowHighlight,
      noteLines,
      markColor,
      isQuestionCard,
      revealState,
      highlighted: highlightedSet.has(uid),
      outlined: outlinedSet.has(uid),
      muted: mutedSet.has(uid),
      statusChips,
      countBadges,
      progress,
      mastery,
      presentation,
      descendantCount,
      children,
    }

    ancestorMap[uid] = ancestors
    nodeByUid[uid] = articleNode
    totalNodeCount += 1
    if (revealState !== 'placeholder') {
      totalCharCount += plainText.replace(/\s+/g, '').length
      for (const line of noteLines) {
        totalCharCount += line.replace(/\s+/g, '').length
      }
    }

    if (depth === 1 && hasChildren) {
      collapsibleUids.push(uid)
    } else if (depth === 2 && hasChildren) {
      collapsibleUids.push(uid)
    }

    return articleNode
  }

  const root = walk(doc.root, null, 0, 0, [], []) ?? {
    uid: getMindMapNodeUid(doc.root, 'root'),
    depth: 0,
    parentUid: null,
    siblingIndex: 0,
    displayNumber: null,
    plainText: '未命名导图',
    storedText: '未命名导图',
    isRichText: false,
    hasYellowHighlight: false,
    noteLines: [],
    markColor: null,
    isQuestionCard: false,
    highlighted: false,
    outlined: false,
    muted: false,
    statusChips: [],
    countBadges: [],
    progress: null,
    presentation: 'title',
    descendantCount: 0,
    children: [],
  }

  const subtreeHasHighlight = (node: MindMapArticleNode): boolean =>
    node.highlighted || node.children.some(subtreeHasHighlight)

  for (const section of root.children) {
    tocItems.push({
      uid: section.uid,
      title: section.revealState === 'placeholder' ? '（待揭晓章节）' : section.plainText,
      number: section.displayNumber,
      depth: 1,
      descendantCount: section.descendantCount,
      highlighted: section.highlighted,
      hasHighlightInSubtree: subtreeHasHighlight(section),
    })
    for (const child of section.children) {
      if (child.presentation === 'subsection') {
        tocItems.push({
          uid: child.uid,
          title: child.revealState === 'placeholder' ? '（待揭晓小节）' : child.plainText,
          number: null,
          depth: 2,
          descendantCount: child.descendantCount,
          highlighted: child.highlighted,
          hasHighlightInSubtree: subtreeHasHighlight(child),
        })
      }
    }
  }

  return {
    root,
    tocItems,
    collapsibleUids,
    ancestorMap,
    nodeByUid,
    totalNodeCount,
    totalCharCount,
    sectionCount: root.children.length,
  }
}

export function buildMindMapArticleMarkdown(model: MindMapArticleModel): string {
  const lines: string[] = []
  const pushNote = (noteLines: string[], indent = '') => {
    if (noteLines.length === 0) return
    noteLines.forEach((line, index) => {
      lines.push(`${indent}> ${index === 0 ? '备注：' : ''}${line}`)
    })
  }

  lines.push(`# ${model.root.plainText}`)
  if (model.root.noteLines.length > 0) {
    lines.push('')
    pushNote(model.root.noteLines)
  }

  const walk = (node: MindMapArticleNode, listDepth: number) => {
    if (node.revealState === 'placeholder') {
      const indent = '  '.repeat(Math.max(0, listDepth))
      lines.push(`${indent}- [待揭晓]`)
      return
    }

    if (node.presentation === 'section') {
      lines.push('')
      const prefix = node.displayNumber ? `${node.displayNumber} ` : ''
      lines.push(`## ${prefix}${node.plainText}`)
      pushNote(node.noteLines)
      node.children.forEach((child) => walk(child, 0))
      return
    }

    if (node.presentation === 'subsection') {
      lines.push('')
      lines.push(`### ${node.plainText}`)
      pushNote(node.noteLines)
      node.children.forEach((child) => walk(child, 0))
      return
    }

    if (node.presentation === 'lead') {
      const indent = '  '.repeat(Math.max(0, listDepth))
      if (listDepth === 0) {
        lines.push('')
        lines.push(`**${node.plainText}**`)
        pushNote(node.noteLines)
        node.children.forEach((child) => walk(child, 0))
      } else {
        lines.push(`${indent}- **${node.plainText}**`)
        pushNote(node.noteLines, `${indent}  `)
        node.children.forEach((child) => walk(child, listDepth + 1))
      }
      return
    }

    if (node.presentation === 'paragraph' && listDepth === 0) {
      lines.push('')
      lines.push(node.plainText)
      pushNote(node.noteLines)
      return
    }

    const indent = '  '.repeat(Math.max(0, listDepth))
    lines.push(`${indent}- ${node.plainText}`)
    pushNote(node.noteLines, `${indent}  `)
    node.children.forEach((child) => walk(child, listDepth + 1))
  }

  model.root.children.forEach((section) => walk(section, 0))

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
