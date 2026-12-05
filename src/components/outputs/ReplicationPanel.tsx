import { useTranslation } from 'react-i18next'
import { estimateReplicationBandwidth } from '../../engines/aggregation/replication'
import { fmtGBps, fmtGbps } from '../../engines/export/pptx/format'
import type { SourceReplication } from '../../types'

export interface ReplicationPanelProps {
  replication: readonly SourceReplication[]
}

const shortStamp = (iso: string): string => iso.slice(0, 16).replace('T', ' ')

/**
 * Replication bandwidth estimate, one block per Live Optics file, no total
 * (ADR-0021). Same figures and wording as the overview slide of the deck;
 * strings are shared with the `pptx` namespace.
 */
export function ReplicationPanel({ replication }: ReplicationPanelProps) {
  const { t } = useTranslation('pptx')
  if (replication.length === 0) return null

  return (
    <section className="panel" aria-labelledby="replication-heading">
      <h2
        id="replication-heading"
        className="text-lg font-semibold text-slate-900 dark:text-slate-100"
      >
        {t('replication.title')}
      </h2>
      <div className="mt-3 flex flex-col gap-4">
        {replication.map(({ file, inputs }) => {
          const e = estimateReplicationBandwidth(inputs)
          const figures = [
            { key: 'peak', label: t('replication.labels.peak'), b: e.peak, main: true },
            { key: 'p95', label: t('replication.labels.p95'), b: e.p95, main: false },
            { key: 'average', label: t('replication.labels.average'), b: e.average, main: false },
          ]
          return (
            <div key={file}>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                <span className="font-semibold">{file}</span>
                {inputs.start != null && inputs.end != null ? (
                  <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                    {t('replication.window', {
                      start: shortStamp(inputs.start),
                      end: shortStamp(inputs.end),
                    })}
                  </span>
                ) : null}
              </p>
              <dl className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {figures.map(({ key, label, b, main }) => (
                  <div
                    key={key}
                    className="rounded-lg bg-white px-4 py-3 ring-1 ring-slate-200 dark:bg-surface-800 dark:ring-0"
                  >
                    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd
                      className={
                        main
                          ? 'text-2xl font-semibold text-slate-900 dark:text-slate-100'
                          : 'text-xl text-slate-700 dark:text-slate-300'
                      }
                    >
                      {fmtGbps(b.gbps)} Gb/s
                      <span className="ml-2 text-sm text-slate-500 dark:text-slate-400">
                        {fmtGBps(b.gBps)} GB/s
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )
        })}
      </div>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        {t('replication.assumptionAllWrites')}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t('replication.rttNote')}</p>
    </section>
  )
}
