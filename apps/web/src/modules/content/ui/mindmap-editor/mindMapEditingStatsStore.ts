import { countMindMapTextMetrics, type MindMapTextMetrics } from '@/modules/content/domain/mindmap-document-entity'

export interface MindMapEditingStatsSnapshot {
  nodeUid: string
  metrics: MindMapTextMetrics
}

export class MindMapEditingStatsStore {
  private snapshot: MindMapEditingStatsSnapshot | null = null
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): MindMapEditingStatsSnapshot | null => this.snapshot

  /** 只敲空格、改标点等不改变统计的按键直接吞掉，不触发重渲染。 */
  publish(nodeUid: string, draftText: string) {
    const metrics = countMindMapTextMetrics(draftText)
    const current = this.snapshot
    if (
      current && current.nodeUid === nodeUid && current.metrics.words === metrics.words
      && current.metrics.chars === metrics.chars
    ) {
      return
    }
    this.snapshot = { nodeUid, metrics }
    this.emit()
  }

  clear() {
    if (!this.snapshot) return
    this.snapshot = null
    this.emit()
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }
}
