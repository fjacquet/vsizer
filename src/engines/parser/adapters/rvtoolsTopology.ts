import type { z } from 'zod'
import type { Topology } from '../../../types'
import { emptyTopology } from '../../../types/topology'
import type { ParsedWorkbook } from '../parseXlsx'
import {
  DatastoreRowSchema,
  HbaRowSchema,
  LunRowSchema,
  PortgroupRowSchema,
  SwitchRowSchema,
  VmDiskRowSchema,
  VmkRowSchema,
  VmNicRowSchema,
} from '../schemas'
import { findSheet, mapColumns, readCol, readNumber, readString } from './columnMap'

const VCENTER = ['vi sdk server']
const PATH_COLS = ['path 1', 'path 2', 'path 3', 'path 4', 'path 5', 'path 6', 'path 7', 'path 8']

const splitList = (v: unknown): string[] =>
  readString(v)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

// `/^\d+$/` only: ranges ("100-200") and "trunk" have no single VLAN id.
const readVlan = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 ? v : null
  const s = readString(v)
  return /^\d+$/.test(s) ? Number(s) : null
}

const readDatastore = (path: unknown): string => /^\[([^\]]+)\]/.exec(readString(path))?.[1] ?? ''

const adapterOf = (path: string): string => path.split(':')[0]?.trim() ?? ''

type Row = Record<string, unknown>

/** Map one tab's rows through `build`, keep those the schema accepts; `[]` when the tab is absent. */
const parseTab = <T>(
  workbook: ParsedWorkbook,
  names: readonly string[],
  schema: z.ZodType<T>,
  cols: Record<string, readonly string[]>,
  build: (row: Row, c: Record<string, string | undefined>, vcenter: string) => unknown,
): T[] => {
  const sheet = findSheet(
    workbook,
    names.flatMap((n) => [n, `rvtools_tab${n}`]),
  )
  if (!sheet) return []
  const c = mapColumns(sheet.headers, { vcenter: VCENTER, ...cols })
  const out: T[] = []
  for (const row of sheet.rows) {
    const parsed = schema.safeParse(build(row, c, readString(readCol(row, c.vcenter))))
    if (parsed.success) out.push(parsed.data)
  }
  return out
}

const str = (row: Row, c: Record<string, string | undefined>, k: string): string =>
  readString(readCol(row, c[k]))

/**
 * Parse the RVTools tabs that describe VM -> host -> network/storage topology
 * (ADR-0022). Missing tabs yield empty arrays; invalid rows are dropped silently.
 */
export const adaptRvtoolsTopology = (workbook: ParsedWorkbook): Topology => {
  const t = emptyTopology()
  t.vmDisks = parseTab(
    workbook,
    ['vdisk'],
    VmDiskRowSchema,
    { vm: ['vm'], host: ['host'], path: ['path'], mib: ['capacity mib'] },
    (r, c, vcenter) => ({
      vcenter,
      host: str(r, c, 'host'),
      vmName: str(r, c, 'vm'),
      datastore: readDatastore(readCol(r, c.path)),
      capacityMib: readNumber(readCol(r, c.mib)),
    }),
  )
  t.vmNics = parseTab(
    workbook,
    ['vnetwork'],
    VmNicRowSchema,
    { vm: ['vm'], host: ['host'], network: ['network'], sw: ['switch'] },
    (r, c, vcenter) => ({
      vcenter,
      host: str(r, c, 'host'),
      vmName: str(r, c, 'vm'),
      portgroup: str(r, c, 'network'),
      switchName: str(r, c, 'sw'),
    }),
  )
  t.datastores = parseTab(
    workbook,
    ['vdatastore'],
    DatastoreRowSchema,
    { name: ['name'], type: ['type'], cluster: ['cluster name'], hosts: ['hosts'] },
    (r, c, vcenter) => ({
      vcenter,
      name: str(r, c, 'name'),
      type: str(r, c, 'type'),
      clusterName: str(r, c, 'cluster'),
      hosts: splitList(readCol(r, c.hosts)),
    }),
  )
  const dvPortgroups = parseTab(
    workbook,
    ['dvport'],
    PortgroupRowSchema,
    { port: ['port'], sw: ['switch'], vlan: ['vlan'] },
    (r, c, vcenter) => ({
      vcenter,
      name: str(r, c, 'port'),
      switchName: str(r, c, 'sw'),
      host: null,
      vlan: readVlan(readCol(r, c.vlan)),
    }),
  )
  const stdPortgroups = parseTab(
    workbook,
    ['vport'],
    PortgroupRowSchema,
    { host: ['host'], pg: ['port group'], sw: ['switch'], vlan: ['vlan'] },
    (r, c, vcenter) => ({
      vcenter,
      name: str(r, c, 'pg'),
      switchName: str(r, c, 'sw'),
      host: str(r, c, 'host') || null,
      vlan: readVlan(readCol(r, c.vlan)),
    }),
  )
  t.portgroups = [...dvPortgroups, ...stdPortgroups]
  const dvSwitches = parseTab(
    workbook,
    ['dvswitch'],
    SwitchRowSchema,
    { name: ['switch'], hosts: ['host members'] },
    (r, c, vcenter) => ({
      vcenter,
      name: str(r, c, 'name'),
      distributed: true,
      hosts: splitList(readCol(r, c.hosts)),
    }),
  )
  // One row per host/switch pair: standard switches are keyed per host downstream.
  const stdSwitches = parseTab(
    workbook,
    ['vswitch'],
    SwitchRowSchema,
    { host: ['host'], name: ['switch'] },
    (r, c, vcenter) => ({
      vcenter,
      name: str(r, c, 'name'),
      distributed: false,
      hosts: [str(r, c, 'host')].filter(Boolean),
    }),
  )
  t.switches = [...dvSwitches, ...stdSwitches]
  t.vmks = parseTab(
    workbook,
    ['vsc_vmk'],
    VmkRowSchema,
    { host: ['host'], pg: ['port group'], ip: ['ip address'], mask: ['subnet mask'] },
    (r, c, vcenter) => ({
      vcenter,
      host: str(r, c, 'host'),
      portgroup: str(r, c, 'pg'),
      ip: str(r, c, 'ip'),
      subnetMask: str(r, c, 'mask'),
    }),
  )
  t.hbas = parseTab(
    workbook,
    ['vhba'],
    HbaRowSchema,
    { host: ['host'], device: ['device'], type: ['type'] },
    (r, c, vcenter) => ({
      vcenter,
      host: str(r, c, 'host'),
      device: str(r, c, 'device'),
      type: str(r, c, 'type'),
    }),
  )
  t.luns = parseTab(
    workbook,
    ['vmultipath'],
    LunRowSchema,
    {
      host: ['host'],
      ds: ['datastore'],
      disk: ['disk'],
      vendor: ['vendor'],
      model: ['model'],
      ...Object.fromEntries(PATH_COLS.map((p) => [p, [p]])),
    },
    (r, c, vcenter) => ({
      vcenter,
      host: str(r, c, 'host'),
      datastore: str(r, c, 'ds'),
      disk: str(r, c, 'disk'),
      vendor: str(r, c, 'vendor'),
      model: str(r, c, 'model'),
      adapters: [...new Set(PATH_COLS.map((p) => adapterOf(str(r, c, p))).filter(Boolean))],
    }),
  )
  return t
}
