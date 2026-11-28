import { request } from '@/shared/api/http'
import type { ExportBundleRequest, ExportBundleResponse, ExportCatalogResponse } from '@/shared/api/contracts/produce'

export const getExportCatalog = (signal?: AbortSignal) => request<ExportCatalogResponse>('/produce/export-catalog', { signal })

export const getExportBundle = (data: ExportBundleRequest, signal?: AbortSignal) => request<ExportBundleResponse>('/produce/export-bundle', {
  method: 'POST', body: JSON.stringify(data), signal, persistence: false, timeoutMs: 60000,
})
