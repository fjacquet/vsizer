import { describe, expect, it } from 'vitest'
import { buildXlsxBuffer } from '../../../test/fixtures/buildXlsx'
import { parseXlsx } from '../parseXlsx'
import { adaptRvtools, adaptRvtoolsVHost, adaptRvtoolsVInfo } from './rvtools'

const rvtoolsWorkbook = (overrides?: {
  vInfoRows?: ReadonlyArray<ReadonlyArray<unknown>>
  vHostRows?: ReadonlyArray<ReadonlyArray<unknown>>
}) =>
  parseXlsx(
    buildXlsxBuffer({
      vInfo: overrides?.vInfoRows ?? [
        // `Host` column matches the real RVTools 4.x layout — used by
        // synthesizeOrphanClusters (ADR-0014) to attribute clusterless
        // VMs to their standalone host.
        ['VM', 'Powerstate', 'Cluster', 'Host', 'CPUs', 'Memory'],
        ['vm-app-1', 'poweredOn', 'CL_DEMO_1', 'esx-01', 4, 8192],
        ['vm-db-1', 'poweredOff', 'CL_DEMO_1', 'esx-02', 8, 16384],
        ['vm-web-1', 'poweredOn', 'CL_DEMO_2', 'esx-03', 2, 4096],
      ],
      vHost: overrides?.vHostRows ?? [
        ['Host', 'Cluster', '# Cores', 'Speed (MHz)', '# Memory', '# CPU usage %', '# Mem usage %'],
        ['esx-01', 'CL_DEMO_1', 24, 2400, 524288, 30.9, 28.9],
        ['esx-02', 'CL_DEMO_1', 24, 2400, 524288, 25.1, 32.4],
        ['esx-03', 'CL_DEMO_2', 16, 2200, 262144, 18.2, 22.5],
      ],
    }),
  )

describe('adaptRvtoolsVInfo', () => {
  it('maps the canonical English RVTools columns', () => {
    const wb = rvtoolsWorkbook()
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)

    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({
      vmName: 'vm-app-1',
      cluster: 'CL_DEMO_1',
      host: 'esx-01',
      vcpu: 4,
      vramMb: 8192,
      activeMemMb: null,
      // ADR-0012: column absent in this fixture → null preserved.
      cpuReadinessPercent: null,
      poweredOn: true,
    })
    expect(rows[1]?.poweredOn).toBe(false)
  })

  // ADR-0012: parse the canonical RVTools 4.x "Overall Cpu Readiness" column.
  it('reads the canonical "Overall Cpu Readiness" column from vInfo', () => {
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory', 'Overall Cpu Readiness'],
        ['vm-busy', 'poweredOn', 'CL_X', 4, 8192, 12.4],
        ['vm-idle', 'poweredOn', 'CL_X', 2, 4096, 0],
        ['vm-blank', 'poweredOn', 'CL_X', 2, 4096, null],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    expect(rows[0]?.cpuReadinessPercent).toBeCloseTo(12.4, 4)
    // 0 is a legitimate report (VM ran ready 0 % of the time) and must
    // NOT collapse to null — that distinction matters for the
    // readinessAvailable flag in the aggregator (ADR-0012 §2).
    expect(rows[1]?.cpuReadinessPercent).toBe(0)
    // Blank cell within an existing column → null (not 0).
    expect(rows[2]?.cpuReadinessPercent).toBeNull()
  })

  it('falls back through the alias list for "% Cpu Readiness" and "Cpu Readiness"', () => {
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory', 'Cpu Readiness'],
        ['vm-alias', 'poweredOn', 'CL_X', 4, 8192, 6.7],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    expect(rows[0]?.cpuReadinessPercent).toBeCloseTo(6.7, 4)
  })

  // ADR-0012 §2: corrupted cells must NOT silently parse to 0%.
  // The shared `readNumber` helper would do so (its docstring says
  // "invalid inputs surface as zeros"); we use a strict per-cell parser
  // instead so absence stays absence — see parseReadinessCell rationale
  // in rvtools.ts.
  it('rejects Excel error sentinels (#REF!, #DIV/0!, #VALUE!, #NAME?, #NUM!) as null, not 0', () => {
    const sentinels = ['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#NUM!', '#ERROR!']
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory', 'Overall Cpu Readiness'],
        ...sentinels.map((s, i) => [`vm-${i}`, 'poweredOn', 'CL_X', 2, 4096, s]),
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    for (const row of rows) {
      expect(row.cpuReadinessPercent).toBeNull()
    }
  })

  it('rejects manual placeholders ("N/A", "NA", "-", "--") as null, not 0', () => {
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory', 'Overall Cpu Readiness'],
        ['vm-na', 'poweredOn', 'CL_X', 2, 4096, 'N/A'],
        ['vm-na2', 'poweredOn', 'CL_X', 2, 4096, 'NA'],
        ['vm-dash', 'poweredOn', 'CL_X', 2, 4096, '-'],
        ['vm-ddash', 'poweredOn', 'CL_X', 2, 4096, '--'],
        ['vm-blank', 'poweredOn', 'CL_X', 2, 4096, '   '],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    for (const row of rows) {
      expect(row.cpuReadinessPercent).toBeNull()
    }
  })

  it('still parses a percent-suffixed numeric string and locale-comma decimals', () => {
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory', 'Overall Cpu Readiness'],
        ['vm-pct', 'poweredOn', 'CL_X', 2, 4096, '7.5%'],
        ['vm-comma', 'poweredOn', 'CL_X', 2, 4096, '7,5'],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    expect(rows[0]?.cpuReadinessPercent).toBeCloseTo(7.5, 4)
    expect(rows[1]?.cpuReadinessPercent).toBeCloseTo(7.5, 4)
  })

  it('rejects non-finite numeric inputs (Infinity, NaN) as null', () => {
    // These shouldn't happen in real RVTools output but guard against
    // post-processed CSV pipelines that injected them.
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory', 'Overall Cpu Readiness'],
        ['vm-inf', 'poweredOn', 'CL_X', 2, 4096, Number.POSITIVE_INFINITY],
        ['vm-nan', 'poweredOn', 'CL_X', 2, 4096, Number.NaN],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    for (const row of rows) {
      expect(row.cpuReadinessPercent).toBeNull()
    }
  })

  it('tolerates French-localized column headers', () => {
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['Nom de la VM', 'Status', 'Grappe', 'vCPU', 'Mémoire'],
        ['vm-fr', 'poweredOn', 'CL_FR', 6, 12288],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    expect(rows[0]).toMatchObject({
      vmName: 'vm-fr',
      cluster: 'CL_FR',
      vcpu: 6,
      vramMb: 12288,
      poweredOn: true,
    })
  })

  // ADR-0014: preserve the per-VM Host column so the parser can later
  // attribute clusterless VMs to their standalone host.
  it('reads the canonical RVTools "Host" column from vInfo', () => {
    const wb = rvtoolsWorkbook()
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    expect(rows.map((r) => r.host)).toEqual(['esx-01', 'esx-02', 'esx-03'])
  })

  it('leaves host empty when the column is absent', () => {
    const wb = rvtoolsWorkbook({
      vInfoRows: [
        ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory'],
        ['vm-no-host', 'poweredOn', 'CL', 2, 4096],
      ],
    })
    const sheet = wb.sheets.get('vInfo')
    if (!sheet) throw new Error('fixture missing vInfo')
    const rows = adaptRvtoolsVInfo(sheet)
    expect(rows[0]?.host).toBe('')
  })
})

describe('adaptRvtoolsVHost', () => {
  it('maps the canonical English RVTools columns', () => {
    const wb = rvtoolsWorkbook()
    const sheet = wb.sheets.get('vHost')
    if (!sheet) throw new Error('fixture missing vHost')
    const rows = adaptRvtoolsVHost(sheet)

    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({
      hostName: 'esx-01',
      cluster: 'CL_DEMO_1',
      cores: 24,
      speedMhz: 2400,
      memoryMb: 524288,
      // 30.9 % → 0.309
      cpuRatio: 0.309,
      ramRatio: 0.289,
    })
  })

  it('reads small percentages as percentages, not as ratios', () => {
    const wb = rvtoolsWorkbook({
      vHostRows: [
        ['Host', 'Cluster', '# Cores', 'Speed', '# Memory', '# CPU usage %', '# Mem usage %'],
        ['esx-idle', 'CL_X', 12, 2100, 262144, 1, 0.5],
      ],
    })
    const sheet = wb.sheets.get('vHost')
    if (!sheet) throw new Error('fixture missing vHost')
    const rows = adaptRvtoolsVHost(sheet)
    expect(rows[0]?.cpuRatio).toBe(0.01)
    expect(rows[0]?.ramRatio).toBe(0.005)
  })

  it('clamps cores and speed to a minimum of 1 to satisfy the schema', () => {
    const wb = rvtoolsWorkbook({
      vHostRows: [
        ['Host', 'Cluster', '# Cores', 'Speed', '# Memory', '# CPU usage %', '# Mem usage %'],
        ['esx-bad', 'CL_X', 0, 0, 0, 25, 25],
      ],
    })
    const sheet = wb.sheets.get('vHost')
    if (!sheet) throw new Error('fixture missing vHost')
    const rows = adaptRvtoolsVHost(sheet)
    expect(rows[0]?.cores).toBe(1)
    expect(rows[0]?.speedMhz).toBe(1)
  })

  it('falls back to memoryMb=0 when the column is missing', () => {
    // Old RVTools build with no "# Memory" column.
    const wb = rvtoolsWorkbook({
      vHostRows: [
        ['Host', 'Cluster', '# Cores', 'Speed', '# CPU usage %', '# Mem usage %'],
        ['esx-old', 'CL_X', 12, 2100, 25, 30],
      ],
    })
    const sheet = wb.sheets.get('vHost')
    if (!sheet) throw new Error('fixture missing vHost')
    const rows = adaptRvtoolsVHost(sheet)
    expect(rows[0]?.memoryMb).toBe(0)
  })

  it('reads RVTools canonical "CPU usage %" and "Memory usage %" headers (regression)', () => {
    // The legacy Python reference reads exactly these column names; an
    // earlier alias list missed "Memory usage %" and silently produced
    // ramRatio = 0 across the dashboard. Pin both spellings here.
    const wb = rvtoolsWorkbook({
      vHostRows: [
        ['Host', 'Cluster', '# Cores', 'Speed', '# Memory', 'CPU usage %', 'Memory usage %'],
        ['esx-canon', 'CL_X', 24, 2400, 524288, 32.5, 47.8],
      ],
    })
    const sheet = wb.sheets.get('vHost')
    if (!sheet) throw new Error('fixture missing vHost')
    const rows = adaptRvtoolsVHost(sheet)
    expect(rows[0]?.cpuRatio).toBeCloseTo(0.325, 4)
    expect(rows[0]?.ramRatio).toBeCloseTo(0.478, 4)
  })

  it('tolerates the FR alias "Mémoire"', () => {
    const wb = rvtoolsWorkbook({
      vHostRows: [
        ['Nom hôte', 'Grappe', 'Cœurs', 'Vitesse', 'Mémoire', '# CPU usage %', '# Mem usage %'],
        ['esx-fr', 'CL_FR', 12, 2100, 196608, 25, 30],
      ],
    })
    const sheet = wb.sheets.get('vHost')
    if (!sheet) throw new Error('fixture missing vHost')
    const rows = adaptRvtoolsVHost(sheet)
    expect(rows[0]?.memoryMb).toBe(196608)
  })
})

describe('adaptRvtools (orchestrator)', () => {
  it('returns both row sets for a complete workbook', () => {
    const result = adaptRvtools(rvtoolsWorkbook())
    expect(result.vinfo).toHaveLength(3)
    expect(result.vhost).toHaveLength(3)
  })

  it('returns empty arrays when the expected sheets are missing', () => {
    const wb = parseXlsx(buildXlsxBuffer({ Random: [['foo']] }))
    expect(adaptRvtools(wb)).toEqual({ vinfo: [], vhost: [] })
  })

  it('parses workbooks whose sheets carry the "RVTools_tab*" table-name prefix', () => {
    // Some RVTools builds and post-processed combined exports leave the
    // internal table names (RVTools_tabvInfo / RVTools_tabvHost) as sheet
    // names. The contents are unchanged, only the sheet labels differ.
    const wb = parseXlsx(
      buildXlsxBuffer({
        RVTools_tabvInfo: [
          ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory'],
          ['vm-prefixed', 'poweredOn', 'CL_PFX', 4, 8192],
        ],
        RVTools_tabvHost: [
          ['Host', 'Cluster', '# Cores', 'Speed', '# Memory', 'CPU usage %', 'Memory usage %'],
          ['esx-pfx', 'CL_PFX', 24, 2400, 524288, 30.9, 28.9],
        ],
      }),
    )
    const out = adaptRvtools(wb)
    expect(out.vinfo).toHaveLength(1)
    expect(out.vhost).toHaveLength(1)
    expect(out.vinfo[0]?.vmName).toBe('vm-prefixed')
    expect(out.vhost[0]?.hostName).toBe('esx-pfx')
  })

  it('matches sheet names case-insensitively', () => {
    const wb = parseXlsx(
      buildXlsxBuffer({
        VINFO: [
          ['VM', 'Powerstate', 'Cluster', 'CPUs', 'Memory'],
          ['vm-1', 'poweredOn', 'CL', 2, 4096],
        ],
        vhost: [
          ['Host', 'Cluster', '# Cores', 'Speed', '# CPU usage %', '# Mem usage %'],
          ['h-1', 'CL', 12, 2400, 25, 30],
        ],
      }),
    )
    const out = adaptRvtools(wb)
    expect(out.vinfo).toHaveLength(1)
    expect(out.vhost).toHaveLength(1)
  })
})

describe('adaptRvtools — same cluster name in two datacenters', () => {
  it('keeps the two clusters apart, suffixed with the datacenter', () => {
    const wb = parseXlsx(
      buildXlsxBuffer({
        vInfo: [
          ['VM', 'Powerstate', 'Datacenter', 'Cluster', 'Host', 'CPUs', 'Memory'],
          ['vm-a', 'poweredOn', 'DC1', 'P', 'esx-a', 2, 4096],
          ['vm-b', 'poweredOn', 'DC2', 'P', 'esx-b', 2, 4096],
        ],
        vHost: [
          ['Host', 'Datacenter', 'Cluster', '# Cores', 'Speed', 'CPU usage %'],
          ['esx-a', 'DC1', 'P', 16, 2400, 1],
          ['esx-b', 'DC2', 'P', 16, 2400, 2],
        ],
      }),
    )
    const out = adaptRvtools(wb)
    expect(out.vhost.map((h) => h.cluster)).toEqual(['P [DC1]', 'P [DC2]'])
    expect(out.vinfo.map((v) => v.cluster)).toEqual(['P [DC1]', 'P [DC2]'])
    expect(out.vhost.map((h) => h.cpuRatio)).toEqual([0.01, 0.02])
  })
})
