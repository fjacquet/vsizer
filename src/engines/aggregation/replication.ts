import type { ReplicationInputs } from '../../types'

/** A throughput in both units the deck shows (decimal: 1 GB = 10^9 B, 1 Gb = 10^9 bit). */
export interface Bandwidth {
  gbps: number
  gBps: number
}

export interface ReplicationEstimate {
  peak: Bandwidth
  p95: Bandwidth
  average: Bandwidth
}

const KIB = 1024
const MIB = 1_048_576
const SECONDS_PER_DAY = 86_400

const fromBytesPerSecond = (bytesPerSecond: number): Bandwidth => {
  const gBps = bytesPerSecond / 1e9
  return { gbps: gBps * 8, gBps }
}

/**
 * Write bandwidth a synchronous replication link must carry (ADR-0021).
 * Peak and 95th percentile count every I/O as a write at the average write
 * size; the average comes from the daily written volume.
 */
export const estimateReplicationBandwidth = (inputs: ReplicationInputs): ReplicationEstimate => ({
  peak: fromBytesPerSecond(inputs.peakIops * inputs.avgWriteIoKiB * KIB),
  p95: fromBytesPerSecond(inputs.p95Iops * inputs.avgWriteIoKiB * KIB),
  average: fromBytesPerSecond((inputs.dailyWriteMiB * MIB) / SECONDS_PER_DAY),
})
