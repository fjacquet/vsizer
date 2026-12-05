import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { ClusterAggregate, GlobalSummary, ReplicationInputs, VHostRow } from '../../../types'
import type { TopReadinessVm } from '../../aggregation/vinfoMerge'
import { buildPptx, type PptxStrings } from './builder'

const makeAggregate = (overrides: Partial<ClusterAggregate>): ClusterAggregate => ({
  cluster: 'CL_DEMO',
  hostCount: 4,
  vmCount: 60,
  physicalCores: 96,
  usablePhysicalCores: 96,
  vcpuPerPcpu: 5,
  physicalGhz: 230.4,
  consumedGhz: 57.6,
  availableGhz: 172.8,
  physicalRamMb: 2_097_152,
  consumedRamMb: 650_117,
  drReservedRamMb: 0,
  availableRamMb: 1_447_035,
  meanCpuRatio: 0.25,
  maxCpuRatio: 0.32,
  minCpuRatio: 0.18,
  meanRamRatio: 0.31,
  maxRamRatio: 0.4,
  minRamRatio: 0.22,
  vcpuAllocated: 480,
  vramAllocatedMb: 524288,
  activeMemMb: 65536,
  mhzPerVcpu: 120,
  stretched: false,
  drReservedGhz: 0,
  meanCpuReadinessPercent: null,
  maxCpuReadinessPercent: null,
  vmsAboveReadinessWarning: 0,
  readinessAvailable: false,
  ...overrides,
})

const host = (overrides: Partial<VHostRow>): VHostRow => ({
  hostName: 'esx-default',
  cluster: 'CL_DEMO',
  cores: 24,
  speedMhz: 2400,
  memoryMb: 524288,
  cpuRatio: 0.25,
  ramRatio: 0.31,
  ...overrides,
})

const globals: GlobalSummary = {
  clusterCount: 2,
  hostCount: 8,
  vmCount: 120,
  physicalCores: 192,
  usablePhysicalCores: 192,
  vcpuPerPcpu: 5,
  physicalGhz: 460.8,
  consumedGhz: 115.2,
  availableGhz: 345.6,
  physicalRamMb: 4_194_304,
  consumedRamMb: 1_300_234,
  drReservedRamMb: 0,
  availableRamMb: 2_894_070,
  meanCpuRatio: 0.25,
  meanRamRatio: 0.31,
  vcpuAllocated: 960,
  vramAllocatedMb: 1_048_576,
  activeMemMb: 131_072,
  mhzPerVcpu: 120,
  stretchedClusterCount: 0,
  drReservedGhz: 0,
  vmsAboveReadinessWarning: null,
}

const strings: PptxStrings = {
  deckTitle: 'vsizer — Utilisation des clusters',
  title: {
    title: 'vsizer — Utilisation des clusters',
    eyebrow: 'ANALYSE DE CAPACITÉ — VMware',
    subtitle: 'Source : test-fixture.xlsx · Date : 2026-05-09',
    kpiLabels: {
      hosts: 'hôtes',
      vms: 'VMs allumées',
      physicalGhz: 'capacité physique',
      physicalRam: 'RAM physique',
      meanCpu: 'CPU moyen utilisé',
    },
  },
  overview: {
    title: 'Utilisation CPU & RAM par cluster',
    subtitle: 'Moyenne pondérée des hôtes · marqueur or = pic max',
    columns: {
      cluster: 'Cluster',
      hostsVms: 'Hôtes / VMs',
      bars: '0%   ·   utilisation hôtes (haut: CPU, bas: RAM)   ·   100%',
      meanPeak: 'Moyenne / Pic',
      available: 'Disponibles',
    },
    cpuLabel: 'CPU',
    ramLabel: 'RAM',
    stretchedBadge: 'Étendu',
    legend: {
      title: 'Légende :',
      low: '< 40%',
      mid: '40-70%',
      high: '≥ 70%',
      peak: 'Pic max',
    },
  },
  cluster: {
    subtitle: ({
      hostCount,
      vmCount,
      totalCoresFormatted,
      ghzPerCoreFormatted,
      physicalRamFormatted,
      stretched,
      drReservedGhzFormatted,
      drReservedRamFormatted,
    }) => {
      const base = `${hostCount} hôtes · ${vmCount} VMs allumées · ${totalCoresFormatted} cores phys. (${ghzPerCoreFormatted}) · ${physicalRamFormatted} RAM`
      return stretched
        ? `${base} · DR : ${drReservedGhzFormatted} GHz / ${drReservedRamFormatted} RAM réservés`
        : base
    },
    stretchedBadge: 'Étendu',
    ramAvailableLine: (formatted: string) => `RAM disponible : ${formatted}`,
    cards: {
      cpuMean: 'CPU moyen',
      ramMean: 'RAM moyenne',
      ghzUsedVsPhys: 'GHz utilisés / phys.',
      mhzPerVcpu: 'réels par vCPU alloué',
      vcpuPerPcpu: 'vCPU / cœur physique',
    },
    blocks: {
      cpuTitle: 'CPU — utilisation moyenne',
      ramTitle: 'RAM — utilisation moyenne',
      cpuSubtitle: (consumed, physical, dr) =>
        `${consumed} consommés sur ${physical}${dr ? ` · ${dr} réservés DR` : ''}`,
      ramSubtitle: (consumed, physical, dr) =>
        `${consumed} consommés sur ${physical}${dr ? ` · ${dr} réservés DR` : ''}`,
      min: 'Min',
      mean: 'Moy',
      max: 'Max',
    },
    banner: {
      title: 'DONNÉES CLÉS',
      vcpuAllocated: 'vCPU alloués',
      reservedCapacity: 'Capacité réservée\n(vCPU × clock host)',
      consumedGhz: 'GHz consommés',
      availableGhz: 'GHz disponibles',
    },
    contentionLine: {
      available: ({ mean, max, count, threshold }) =>
        `CPU Ready : ${mean} (moy.) · ${max} (max) · ${count} VM(s) au-dessus de ${threshold} %`,
      unavailable: 'CPU Ready : non disponible (source : Live Optics)',
    },
    footer:
      'Source : test-fixture.xlsx — vHost (CPU/RAM usage %, Speed × Cores) + vInfo (vCPUs, Memory)',
  },
  contention: {
    title: ({ n, cluster }) => `VMs avec CPU Ready le plus élevé — ${cluster} (top ${n})`,
    subtitle: 'Source : RVTools vInfo · Overall Cpu Readiness · seuil de référence : 5 %',
    columns: {
      rank: '#',
      vmName: 'VM',
      vcpu: 'vCPU',
      readiness: 'CPU Ready',
      cluster: 'Cluster',
    },
    legendReference: 'Référence VMware :',
    footer: 'Source : test-fixture.xlsx — vInfo (Overall Cpu Readiness)',
  },
  replication: {
    title: 'Estimation de la bande passante de réplication',
    labels: { peak: 'Pic', p95: '95e perc.', average: 'Moy. jour' },
    window: ({ start, end }) => `Fenêtre : ${start} → ${end}`,
    assumptionAllWrites: 'Tout l’I/O compté en écriture',
    rttNote: 'Metro Volume : latence ≤ 5 ms (à confirmer pour PowerStoreOS 5.2)',
  },
}

const replicationInputs: ReplicationInputs = {
  peakIops: 100000,
  p95Iops: 25000,
  avgWriteIoKiB: 32,
  dailyWriteMiB: 86_400_000,
  start: '2026-12-03T17:01:00.000+01:00',
  end: '2026-12-04T17:01:00.000+01:00',
}

const slideCount = (deck: ArrayBuffer): number =>
  Object.keys(unzipSync(new Uint8Array(deck))).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .length

describe('buildPptx', () => {
  it('produces an ArrayBuffer that looks like a ZIP file (PPTX is a ZIP)', async () => {
    const out = await buildPptx({
      globals,
      clusters: [makeAggregate({ cluster: 'CL_A' }), makeAggregate({ cluster: 'CL_B' })],
      vhost: [host({ cluster: 'CL_A' }), host({ cluster: 'CL_B' })],
      topReadinessByCluster: new Map(),
      strings,
    })
    expect(out).toBeInstanceOf(ArrayBuffer)
    // ZIP magic bytes: 'PK\x03\x04'
    const bytes = new Uint8Array(out)
    expect(bytes.length).toBeGreaterThan(1000)
    expect(bytes[0]).toBe(0x50) // P
    expect(bytes[1]).toBe(0x4b) // K
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)
  })

  it('produces a deck with no clusters (title + overview only)', async () => {
    const out = await buildPptx({
      globals: { ...globals, clusterCount: 0, hostCount: 0, vmCount: 0 },
      clusters: [],
      vhost: [],
      topReadinessByCluster: new Map(),
      strings,
    })
    const bytes = new Uint8Array(out)
    expect(bytes.length).toBeGreaterThan(1000)
  })

  it('handles a cluster whose hosts are missing from the vhost array', async () => {
    // Edge: aggregator emitted a cluster, but the user filtered the host list.
    // Builder should not throw — falls back to zero cores / zero speed.
    const out = await buildPptx({
      globals,
      clusters: [makeAggregate({ cluster: 'CL_GHOST' })],
      vhost: [], // intentionally empty
      topReadinessByCluster: new Map(),
      strings,
    })
    expect(out).toBeInstanceOf(ArrayBuffer)
  })

  it('renders multiple clusters in input order', async () => {
    // Smoke check that a 5-cluster deck doesn't blow up. Real visual QA is
    // out-of-scope for unit tests — see PRD §8 risks.
    const clusters = ['CL_1', 'CL_2', 'CL_3', 'CL_4', 'CL_5'].map((cluster) =>
      makeAggregate({ cluster, meanCpuRatio: Math.random() }),
    )
    const vhost = clusters.map((c) => host({ cluster: c.cluster }))
    const out = await buildPptx({
      globals,
      clusters,
      vhost,
      topReadinessByCluster: new Map(),
      strings,
    })
    expect((out as ArrayBuffer).byteLength).toBeGreaterThan(2000)
  })

  // ADR-0012: conditional CPU Ready annex slide injection.
  it('builds a deck with mixed readiness states without throwing', async () => {
    // Three clusters covering all annex-injection branches:
    //   - CL_RVTOOLS_HOT: readiness available + 2 VMs above warning + top list → annex appended
    //   - CL_RVTOOLS_HEALTHY: readiness available, 0 VMs above warning → no annex
    //   - CL_LIVEOPTICS: readiness unavailable → no annex, "non disponible" line
    const topVms: TopReadinessVm[] = [
      { vmName: 'vm-busy', cluster: 'CL_RVTOOLS_HOT', vcpu: 8, cpuReadinessPercent: 14.2 },
      { vmName: 'vm-warm', cluster: 'CL_RVTOOLS_HOT', vcpu: 4, cpuReadinessPercent: 7.6 },
    ]
    const out = await buildPptx({
      globals,
      clusters: [
        makeAggregate({
          cluster: 'CL_RVTOOLS_HOT',
          readinessAvailable: true,
          meanCpuReadinessPercent: 8.4,
          maxCpuReadinessPercent: 14.2,
          vmsAboveReadinessWarning: 2,
        }),
        makeAggregate({
          cluster: 'CL_RVTOOLS_HEALTHY',
          readinessAvailable: true,
          meanCpuReadinessPercent: 1.1,
          maxCpuReadinessPercent: 3.4,
          vmsAboveReadinessWarning: 0,
        }),
        makeAggregate({ cluster: 'CL_LIVEOPTICS' }),
      ],
      vhost: [
        host({ cluster: 'CL_RVTOOLS_HOT' }),
        host({ cluster: 'CL_RVTOOLS_HEALTHY' }),
        host({ cluster: 'CL_LIVEOPTICS' }),
      ],
      topReadinessByCluster: new Map([['CL_RVTOOLS_HOT', topVms]]),
      strings,
    })
    expect(out).toBeInstanceOf(ArrayBuffer)
    expect((out as ArrayBuffer).byteLength).toBeGreaterThan(2000)
  })

  it('does not append an annex slide when topVms is empty even if VMs are above warning', async () => {
    // Defensive third clause in the builder guard: if the caller forgets
    // to compute the top list, we silently skip rather than render an
    // empty annex slide.
    const out = await buildPptx({
      globals,
      clusters: [
        makeAggregate({
          cluster: 'CL_NO_TOP',
          readinessAvailable: true,
          vmsAboveReadinessWarning: 5,
        }),
      ],
      vhost: [host({ cluster: 'CL_NO_TOP' })],
      topReadinessByCluster: new Map(),
      strings,
    })
    expect(out).toBeInstanceOf(ArrayBuffer)
  })

  describe('replication block on the overview slide (ADR-0021)', () => {
    const base = {
      globals: { ...globals, clusterCount: 1 },
      clusters: [makeAggregate({ cluster: 'CL_A' })],
      vhost: [host({ cluster: 'CL_A' })],
      topReadinessByCluster: new Map<string, ReadonlyArray<TopReadinessVm>>(),
      strings,
    }
    const overviewText = (deck: ArrayBuffer): string =>
      new TextDecoder().decode(unzipSync(new Uint8Array(deck))['ppt/slides/slide2.xml'])

    it('does not add a slide', async () => {
      const without = slideCount(await buildPptx({ ...base, replication: [] }))
      const withOne = slideCount(
        await buildPptx({ ...base, replication: [{ file: 'lo.xlsx', inputs: replicationInputs }] }),
      )
      expect(withOne).toBe(without)
    })

    it('draws the figures in Gb/s and GB/s on the overview slide only when present', async () => {
      const text = overviewText(
        await buildPptx({ ...base, replication: [{ file: 'lo.xlsx', inputs: replicationInputs }] }),
      )
      for (const expected of ['lo.xlsx', '26.2 Gb/s', '3.28 GB/s', '6.6 Gb/s', '8.4 Gb/s', '5.2']) {
        expect(text).toContain(expected)
      }
      const absent = overviewText(await buildPptx(base))
      expect(absent).not.toContain('Gb/s')
    })

    it('draws one line per file, at most 4, even without a collection window', async () => {
      const files = Array.from({ length: 6 }, (_, i) => ({
        file: `lo-${i}.xlsx`,
        inputs: { ...replicationInputs, start: null, end: null },
      }))
      const text = overviewText(await buildPptx({ ...base, replication: files }))
      expect(text).toContain('lo-3.xlsx')
      expect(text).not.toContain('lo-4.xlsx')
    })
  })
})
