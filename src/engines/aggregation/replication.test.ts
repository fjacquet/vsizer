import { describe, expect, it } from 'vitest'
import type { ReplicationInputs } from '../../types'
import { estimateReplicationBandwidth } from './replication'

const inputs: ReplicationInputs = {
  peakIops: 100000,
  p95Iops: 25000,
  avgWriteIoKiB: 32,
  dailyWriteMiB: 86400,
  start: null,
  end: null,
}

describe('estimateReplicationBandwidth', () => {
  it('converts peak, p95 and daily average to decimal GB/s and Gb/s', () => {
    const e = estimateReplicationBandwidth(inputs)
    // 100 000 IOPS × 32 KiB × 1024 = 3 276 800 000 B/s
    expect(e.peak.gBps).toBeCloseTo(3.2768, 6)
    expect(e.peak.gbps).toBeCloseTo(26.2144, 6)
    // 25 000 × 32 KiB × 1024 = 819 200 000 B/s
    expect(e.p95.gBps).toBeCloseTo(0.8192, 6)
    expect(e.p95.gbps).toBeCloseTo(6.5536, 6)
    // 86 400 MiB / 86 400 s = 1 MiB/s = 1 048 576 B/s
    expect(e.average.gBps).toBeCloseTo(0.001048576, 9)
    expect(e.average.gbps).toBeCloseTo(0.008388608, 9)
  })

  it('reports Gb/s as exactly 8 × GB/s for every figure', () => {
    const e = estimateReplicationBandwidth(inputs)
    for (const b of [e.peak, e.p95, e.average]) expect(b.gbps).toBeCloseTo(b.gBps * 8, 9)
  })
})
