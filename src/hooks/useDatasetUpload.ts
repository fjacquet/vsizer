import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { IngestError, type IngestFile, type IngestResult, ingestDataset } from '../engines/ingest'
import { useDatasetStore } from '../store/datasetStore'

/**
 * Drives the parse → aggregate → store-population pipeline kicked off
 * when a user drops one or more files. Surfaces a status flag so the
 * dropzone can disable itself while parsing.
 *
 * Privacy invariant (ADR-0001): each file body is read into a single
 * `ArrayBuffer`, parsed synchronously, and the aggregates land in the
 * Zustand store. The buffers are dropped after parse — they're never
 * sent over the network. Multi-file batches (ADR-0017) reuse the same
 * pipeline per file and concatenate the resulting rows into one store
 * write.
 */
export function useDatasetUpload(): {
  isUploading: boolean
  uploadFiles(files: File[]): Promise<void>
} {
  const { t } = useTranslation(['upload', 'validation'])
  const setMergedDataset = useDatasetStore((s) => s.setMergedDataset)
  const [isUploading, setIsUploading] = useState(false)

  const uploadFiles = useCallback(
    async (files: File[]): Promise<void> => {
      if (files.length === 0) return
      setIsUploading(true)
      try {
        const ingestFiles: IngestFile[] = []

        for (const file of files) {
          try {
            const buffer = await file.arrayBuffer()
            // Pass raw bytes; ingestDataset calls extractWorkbookBytes once
            // (handles both plain .xlsx and Live Optics .zip).
            ingestFiles.push({ name: file.name, size: file.size, bytes: buffer })
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            toast.error(t('upload:errors.parseFailed', { message: msg }), {
              description: file.name,
            })
          }
        }

        if (ingestFiles.length === 0) return

        let result: IngestResult
        try {
          // No stretched set: a new dataset starts with the DR toggles off.
          result = ingestDataset(ingestFiles)
        } catch (err) {
          if (err instanceof IngestError) {
            if (err.code === 'NO_CLUSTERS') {
              toast.error(t('validation:rows.noClusters'))
            } else {
              toast.error(t('validation:source.unknown'))
            }
            return
          }
          throw err
        }

        for (const f of result.failedFiles) {
          if (f.kind === 'zip') {
            toast.error(t('upload:errors.zipExtractFailed', { message: f.message }), {
              description: f.file,
            })
          } else {
            toast.error(t('validation:source.unknown'), { description: f.file })
          }
        }

        // Top-level source: first file's format. Mixed-source datasets
        // still work because per-row nullable fields (e.g.
        // `cpuReadinessPercent`) handle the asymmetry (ADR-0012).
        setMergedDataset({
          sources: result.sources,
          source: result.source,
          vinfo: result.vinfo,
          vhost: result.vhost,
          parseErrors: result.parseErrors,
          aggregates: result.aggregates,
          globals: result.globals,
          replication: result.replication,
          topology: result.topology,
        })

        if (result.mergedClusters.length > 0) {
          toast.warning(t('upload:errors.mergedClusters'), {
            description: result.mergedClusters.join(', '),
          })
        }

        const totalRowErrors = result.parseErrors.length
        if (totalRowErrors > 0) {
          toast.warning(t('validation:rows.noVms'), {
            description: `${totalRowErrors} rows skipped`,
          })
        }
      } finally {
        setIsUploading(false)
      }
    },
    [setMergedDataset, t],
  )

  return { isUploading, uploadFiles }
}
