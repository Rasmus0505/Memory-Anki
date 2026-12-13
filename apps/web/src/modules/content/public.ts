import { lazy } from 'react'

export * from './domain/knowledge-entity/api'
export * from './domain/mindmap-document-entity'
export * from './domain/palace-entity/api'
export * from './ui/mindmap-editor'
export * from './ui/mindmap-experience'
// Full pages are exported lazily: app-shell providers import this barrel, and a static page export would pull the
// whole palace-catalog and practice graph (editor, freestyle, katex/prosemirror) into the entry chunk.
export const PalaceListPage = lazy(() => import('./ui/palace-catalog/PalaceListPage'))
export const PalaceShelfPage = lazy(() => import('./ui/palace-catalog/PalaceShelfPage'))
export { createEmptyPalaceGroupedListResponse, flattenGroupedPalaces } from './ui/palace-catalog/model/palaceCatalog'
export { buildPalaceParentQuestionTotals, usePalaceParentQuestionTotal } from './ui/palace-catalog/usePalaceParentQuestionTotal'
export * from './ui/palace-favorite'
export * from './ui/palace-menu/palaceMenu'
export * from './ui/palace-menu/MovePalaceDialog'
export * from './ui/palace-menu/usePalaceMenuActions'
export * from './ui/palace-edit/components/PalaceDirectoryTree'
export { lowerRoundStatus, type RoundPalaceStatus } from './ui/palace-edit/components/palaceDirectoryTreeChrome'
export * from './ui/palace-edit/hooks/usePalaceDirectoryTree'
export * from './ui/palace-edit/components/PalaceTemplateDialog'
export * from './ui/palace-edit/hooks/usePalaceEditPage'
export { usePalacePracticeMode } from './ui/palace-edit/hooks/usePalacePracticeMode'
export * from './ui/palace-edit/hooks/usePalaceMindMapFileTransfer'
export * from './ui/palace-edit/model/palace-edit-format'
