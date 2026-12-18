import type { ReplicationInputs, Topology, VHostRow, VInfoRow } from '../../types'
import { emptyTopology } from '../../types/topology'
import { adaptLiveOptics } from './adapters/liveoptics'
import { readReplicationInputs } from './adapters/liveopticsSummary'
import { adaptRvtools } from './adapters/rvtools'
import { adaptRvtoolsTopology } from './adapters/rvtoolsTopology'
import { detectSource, type SourceFormat } from './detectSource'
import { type ParsedWorkbook, parseXlsx } from './parseXlsx'
import { VHostRowSchema, VInfoRowSchema } from './schemas'
import { synthesizeOrphanClusters } from './synthesizeOrphanClusters'

/**
 * Outcome of running the parser against a user-provided workbook. The UI
 * branches on `source`: `unknown` triggers the manual mapping panel,
 * everything else feeds the dashboard. `errors` is empty unless a row
 * failed schema validation (e.g. a malformed cluster column).
 */
export interface ParsedDataset {
  source: SourceFormat
  vinfo: VInfoRow[]
  vhost: VHostRow[]
  /** Per-row validation errors. Use sparingly: V1 surfaces a count, not a
   *  drilldown, so the file remains usable even with a few bad rows. */
  errors: Array<{ sheet: 'vinfo' | 'vhost'; index: number; message: string }>
  /** Live Optics `Summary` I/O figures (ADR-0021); undefined for RVTools
   *  and for exports without a usable `Summary` sheet. */
  replication?: ReplicationInputs
  /** Extra RVTools tabs for the dependency graph (ADR-0022); empty otherwise. */
  topology: Topology
}

const validate = <T>(
  rows: unknown[],
  schema: {
    safeParse: (v: unknown) => { success: boolean; data?: T; error?: { message: string } }
  },
  sheet: 'vinfo' | 'vhost',
): { rows: T[]; errors: ParsedDataset['errors'] } => {
  const out: T[] = []
  const errors: ParsedDataset['errors'] = []
  rows.forEach((row, index) => {
    const result = schema.safeParse(row)
    if (result.success && result.data !== undefined) {
      out.push(result.data)
    } else {
      errors.push({ sheet, index, message: result.error?.message ?? 'invalid row' })
    }
  })
  return { rows: out, errors }
}

/**
 * Run the appropriate adapter against a parsed workbook and validate every
 * row against the canonical schema. Filters out rows that fail validation
 * — the dashboard never sees half-typed rows — and reports them via
 * `errors` so the UI can surface a "N rows skipped" badge.
 */
export const normalizeWorkbook = (workbook: ParsedWorkbook): ParsedDataset => {
  const source = detectSource(workbook)
  const raw =
    source === 'rvtools'
      ? adaptRvtools(workbook)
      : source === 'liveoptics'
        ? adaptLiveOptics(workbook)
        : { vinfo: [], vhost: [] }

  const vinfo = validate<VInfoRow>(raw.vinfo, VInfoRowSchema, 'vinfo')
  const vhost = validate<VHostRow>(raw.vhost, VHostRowSchema, 'vhost')

  // ADR-0014: bucket clusterless hosts under per-host synthetic
  // cluster names so the aggregator doesn't drop them as orphans.
  // No-op when every host already has a cluster (the common case).
  // Runs after schema validation so the input rows are guaranteed
  // typed; the synthesis itself is pure and shape-preserving.
  const bucketed = synthesizeOrphanClusters({ vinfo: vinfo.rows, vhost: vhost.rows })

  return {
    source,
    vinfo: bucketed.vinfo,
    vhost: bucketed.vhost,
    errors: [...vinfo.errors, ...vhost.errors],
    topology: source === 'rvtools' ? adaptRvtoolsTopology(workbook) : emptyTopology(),
    ...(source === 'liveoptics' ? { replication: readReplicationInputs(workbook) } : {}),
  }
}

/**
 * One-shot helper from raw bytes to validated rows. The store wires this
 * directly to the FileDropzone — see `useDatasetUpload` (Step 6).
 */
export const parseDataset = (buffer: ArrayBuffer | Uint8Array): ParsedDataset =>
  normalizeWorkbook(parseXlsx(buffer))
