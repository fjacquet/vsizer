import type { ReplicationInputs } from '../../../types'
import type { ParsedWorkbook } from '../parseXlsx'
import { ReplicationInputsSchema } from '../schemas'
import { findSheet, readNumber, readString } from './columnMap'

/**
 * Read the cluster-level I/O figures from a Live Optics VMWARE workbook's
 * `Summary` sheet (ADR-0021). The sheet is label/value rows with no header
 * row, so `parseXlsx` consumed the first pair as `headers`; it is rebuilt here.
 * Returns `undefined` when the sheet or any required figure is missing.
 */
export const readReplicationInputs = (workbook: ParsedWorkbook): ReplicationInputs | undefined => {
  const sheet = findSheet(workbook, ['summary'])
  const [labelCol, valueCol] = sheet?.headers ?? []
  if (!sheet || labelCol === undefined || valueCol === undefined) return undefined

  const values = new Map<string, unknown>([[labelCol.toLowerCase(), valueCol]])
  for (const row of sheet.rows) {
    values.set(readString(row[labelCol]).toLowerCase(), row[valueCol])
  }

  const text = (label: string): string | null => readString(values.get(label)) || null
  const parsed = ReplicationInputsSchema.safeParse({
    peakIops: readNumber(values.get('iops peak')),
    p95Iops: readNumber(values.get('iops 95th percentile')),
    avgWriteIoKiB: readNumber(values.get('avg write io size (kib)')),
    dailyWriteMiB: readNumber(values.get('avg daily write (mib)')),
    start: text('start time'),
    end: text('end time'),
  })
  return parsed.success ? parsed.data : undefined
}
