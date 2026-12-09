import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getPalacesGroupedApi } from '@/modules/content/domain/palace-entity/api'
import { getSubjectsApi, getSubjectTreeApi } from '@/modules/content/domain/knowledge-entity/api'
import { PALACE_CATALOG_GROUPED_QUERY_KEY } from '@/modules/content/domain/palace-entity/api/catalogQuery'
import {
  buildPalaceDirectoryTree,
  type DirectorySubjectTree,
  type PalaceDirectoryTree,
} from '../model/palaceDirectoryTree'

const EMPTY_TREE: PalaceDirectoryTree = { subjects: [], ungrouped: [] }

export const PALACE_DIRECTORY_TREE_QUERY_KEY = [...PALACE_CATALOG_GROUPED_QUERY_KEY, 'directory-tree'] as const

async function loadPalaceDirectoryTree(): Promise<PalaceDirectoryTree> {
  const [subjects, grouped] = await Promise.all([
    getSubjectsApi(),
    // The boot snapshot predates any binding change made in this editor, so
    // the directory always reads the live catalog.
    getPalacesGroupedApi(undefined, { fresh: true }).catch(() => null),
  ])
  const settled = await Promise.all(
    subjects.map((subject) => getSubjectTreeApi(subject.id)
      .then((chapterTree) => ({ ...chapterTree, subject: chapterTree.subject ?? subject }))
      .catch((): DirectorySubjectTree => ({ subject, chapters: [] }))),
  )
  return buildPalaceDirectoryTree({ subjects, chapterTrees: settled, grouped })
}

export interface UsePalaceDirectoryTreeResult {
  tree: PalaceDirectoryTree
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
}

export interface UsePalaceDirectoryTreeOptions {
  /** Skip fetching while the host is closed; the tree loads on first open. */
  enabled?: boolean
}

export function usePalaceDirectoryTree({ enabled = true }: UsePalaceDirectoryTreeOptions = {}): UsePalaceDirectoryTreeResult {
  const query = useQuery({ queryKey: PALACE_DIRECTORY_TREE_QUERY_KEY, queryFn: loadPalaceDirectoryTree, enabled })
  const { refetch } = query

  const refresh = useCallback(async () => {
    await refetch()
  }, [refetch])

  const error = query.error ? query.error instanceof Error ? query.error.message : '加载宫殿目录失败。' : null

  return {
    tree: query.data ?? EMPTY_TREE,
    // `isPending` (not `isFetching`) is the initial-load signal: once the cache
    // holds a tree, a background revalidation must not bring the spinner back.
    loading: enabled && query.isPending,
    error,
    refresh,
  }
}
