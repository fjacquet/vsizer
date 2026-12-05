/**
 * Cluster-level I/O figures read from the Live Optics VMWARE workbook's
 * `Summary` sheet (ADR-0021). Estate-wide for the collection window — not
 * per cluster, and not additive across files.
 */
export interface ReplicationInputs {
  /** `IOPS Peak` — peak of the total (read + write) IOPS. */
  peakIops: number
  /** `IOPS 95th Percentile`. */
  p95Iops: number
  /** `Avg Write IO Size (KiB)`. */
  avgWriteIoKiB: number
  /** `Avg Daily Write (MiB)`. */
  dailyWriteMiB: number
  /** `Start Time` / `End Time` of the collection window; display only. */
  start: string | null
  end: string | null
}

/** One Live Optics source file's replication inputs, kept per file (no total). */
export interface SourceReplication {
  file: string
  inputs: ReplicationInputs
}
