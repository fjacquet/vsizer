import { describe, expect, it } from 'vitest'
import { buildLiveOpticsXlsx, buildRvToolsXlsx, buildXlsxBuffer } from '../test/fixtures/buildXlsx'
import { emptyTopology } from '../types/topology'
import { ingestDataset } from './ingest'

const rvtools = (): ArrayBuffer =>
  buildXlsxBuffer({
    vInfo: [
      ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory'],
      ['vm-1', 'poweredOn', 'CL_1', 4, 8192],
    ],
    vHost: [
      ['Host', 'Cluster', '# Cores', 'Speed', '# CPU usage %', '# Mem usage %'],
      ['esx-01', 'CL_1', 24, 2400, 30, 28],
    ],
  })

const rvtoolsWithDisk = (vm: string): ArrayBuffer =>
  buildXlsxBuffer({
    vInfo: [
      ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory'],
      [vm, 'poweredOn', 'CL_1', 4, 8192],
    ],
    vHost: [
      ['Host', 'Cluster', '# Cores', 'Speed', '# CPU usage %', '# Mem usage %'],
      ['esx-01', 'CL_1', 24, 2400, 30, 28],
    ],
    vDisk: [
      ['VM', 'Host', 'Path', 'Capacity MiB'],
      [vm, 'esx-01', `[ds-${vm}] ${vm}/${vm}.vmdk`, 1024],
    ],
  })

describe('ingestDataset', () => {
  it('leaves topology empty for a workbook without topology tabs', () => {
    expect(ingestDataset([{ name: 'rv.xlsx', bytes: rvtools() }]).topology).toEqual(emptyTopology())
    expect(ingestDataset([{ name: 'lo.xlsx', bytes: buildLiveOpticsXlsx() }]).topology).toEqual(
      emptyTopology(),
    )
  })

  it('concatenates topology rows from two RVTools files', () => {
    const res = ingestDataset([
      { name: 'a.xlsx', bytes: rvtoolsWithDisk('vm-a') },
      { name: 'b.xlsx', bytes: rvtoolsWithDisk('vm-b') },
    ])
    expect(res.topology.vmDisks.map((d) => d.vmName)).toEqual(['vm-a', 'vm-b'])
  })

  it('collects replication inputs per Live Optics file, keeping file names', () => {
    const res = ingestDataset([{ name: 'lo.xlsx', bytes: buildLiveOpticsXlsx() }])
    expect(res.replication).toEqual([
      {
        file: 'lo.xlsx',
        inputs: {
          peakIops: 100000,
          p95Iops: 25000,
          avgWriteIoKiB: 32,
          dailyWriteMiB: 86400,
          start: '2026-12-03T17:01:00.000+01:00',
          end: '2026-12-04T17:01:00.000+01:00',
        },
      },
    ])
  })

  it('has no replication entries for RVTools or a Live Optics file without Summary', () => {
    expect(ingestDataset([{ name: 'rv.xlsx', bytes: rvtools() }]).replication).toEqual([])
    expect(
      ingestDataset([{ name: 'lo.xlsx', bytes: buildLiveOpticsXlsx(null) }]).replication,
    ).toEqual([])
  })

  it('keeps one row per Live Optics file and skips RVTools files (no total)', () => {
    const res = ingestDataset([
      { name: 'a.xlsx', bytes: buildLiveOpticsXlsx() },
      { name: 'rv.xlsx', bytes: rvtools() },
      { name: 'b.xlsx', bytes: buildLiveOpticsXlsx() },
    ])
    expect(res.replication.map((r) => r.file)).toEqual(['a.xlsx', 'b.xlsx'])
  })

  it('produces aggregates + globals from one RVTools workbook', () => {
    const res = ingestDataset([{ name: 'estate.xlsx', bytes: rvtools() }])
    expect(res.source).toBe('rvtools')
    expect(Object.keys(res.aggregates).length).toBeGreaterThan(0)
    expect(res.globals).not.toBeNull()
    expect(res.sources[0]?.name).toBe('estate.xlsx')
    expect(res.failedFiles).toEqual([])
  })

  it('throws IngestError with code NO_SOURCE when no file parses to a known source', () => {
    expect(() =>
      ingestDataset([{ name: 'junk.xlsx', bytes: new Uint8Array([1, 2, 3]) }]),
    ).toThrowError(expect.objectContaining({ code: 'NO_SOURCE' }))
  })

  it('throws IngestError with code NO_CLUSTERS when workbook has no cluster rows', () => {
    // Build a workbook that is recognized as rvtools but has no cluster data
    const emptyRvtools = buildXlsxBuffer({
      vInfo: [['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory']],
      vHost: [['Host', 'Cluster', '# Cores', 'Speed', '# CPU usage %', '# Mem usage %']],
    })
    expect(() => ingestDataset([{ name: 'empty.xlsx', bytes: emptyRvtools }])).toThrowError(
      expect.objectContaining({ code: 'NO_CLUSTERS' }),
    )
  })

  it('continues processing good files when first file triggers ZipExtractError', () => {
    const badZip = new Uint8Array([0x00, 0x01, 0x02, 0x03]) // junk bytes, not a real zip
    const goodFile = buildRvToolsXlsx()
    const res = ingestDataset([
      { name: 'bad.zip', bytes: badZip },
      { name: 'good.xlsx', bytes: goodFile },
    ])
    // Good file still produced clusters
    expect(Object.keys(res.aggregates).length).toBeGreaterThan(0)
    // Bad file reported in failedFiles with kind 'zip'
    expect(res.failedFiles).toHaveLength(1)
    expect(res.failedFiles[0]).toMatchObject({ file: 'bad.zip', kind: 'zip' })
  })

  it('throws IngestError NO_SOURCE when sole file is a bad zip', () => {
    const badZip = new Uint8Array([0x00, 0x01, 0x02, 0x03])
    expect(() => ingestDataset([{ name: 'bad.zip', bytes: badZip }])).toThrowError(
      expect.objectContaining({ code: 'NO_SOURCE' }),
    )
  })
})
