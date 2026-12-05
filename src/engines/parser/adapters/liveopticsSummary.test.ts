import { describe, expect, it } from 'vitest'
import { buildXlsxBuffer } from '../../../test/fixtures/buildXlsx'
import { parseXlsx } from '../parseXlsx'
import { readReplicationInputs } from './liveopticsSummary'

const START = '2026-12-03T17:01:00.000+01:00'
const END = '2026-12-04T17:01:00.000+01:00'

// `parseXlsx` reads row 1 as headers, so the first label/value pair lands in
// `headers` — the first row below deliberately carries a required label.
const summaryWorkbook = (rows: ReadonlyArray<ReadonlyArray<unknown>>) =>
  parseXlsx(buildXlsxBuffer({ Summary: rows }))

const fullRows = (): Array<Array<unknown>> => [
  ['IOPS Peak', 100000],
  ['IOPS 95th Percentile', 25000],
  ['Avg Write IO Size (KiB)', 32],
  ['Avg Daily Write (MiB)', 86400],
  ['Start Time', START],
  ['End Time', END],
]

describe('readReplicationInputs', () => {
  it('reads all fields, including the pair on the first row', () => {
    expect(readReplicationInputs(summaryWorkbook(fullRows()))).toEqual({
      peakIops: 100000,
      p95Iops: 25000,
      avgWriteIoKiB: 32,
      dailyWriteMiB: 86400,
      start: START,
      end: END,
    })
  })

  it('matches labels case-insensitively and in any order', () => {
    const rows = [
      ['server count', 18],
      ['AVG DAILY WRITE (MIB)', 86400],
      ['end time', END],
      ['  iops 95TH percentile ', 25000],
      ['avg write io size (kib)', 32],
      ['Start Time', START],
      ['iops peak', 100000],
    ]
    expect(readReplicationInputs(summaryWorkbook(rows))).toMatchObject({
      peakIops: 100000,
      p95Iops: 25000,
      avgWriteIoKiB: 32,
      dailyWriteMiB: 86400,
    })
  })

  it('returns undefined when the Summary sheet is absent', () => {
    const wb = parseXlsx(buildXlsxBuffer({ Other: [['a', 'b']] }))
    expect(readReplicationInputs(wb)).toBeUndefined()
  })

  it.each([
    ['blank', null],
    ['zero', 0],
    ['negative', -5],
    ['text', 'N/A'],
  ])('returns undefined when IOPS Peak is %s', (_label, bad) => {
    const rows = fullRows()
    rows[0] = ['IOPS Peak', bad]
    expect(readReplicationInputs(summaryWorkbook(rows))).toBeUndefined()
  })

  it('returns undefined when a required label is missing', () => {
    const rows = fullRows().filter((r) => r[0] !== 'Avg Write IO Size (KiB)')
    expect(readReplicationInputs(summaryWorkbook(rows))).toBeUndefined()
  })

  it('start and end are null when absent', () => {
    const rows = fullRows().slice(0, 4)
    expect(readReplicationInputs(summaryWorkbook(rows))).toEqual({
      peakIops: 100000,
      p95Iops: 25000,
      avgWriteIoKiB: 32,
      dailyWriteMiB: 86400,
      start: null,
      end: null,
    })
  })
})
