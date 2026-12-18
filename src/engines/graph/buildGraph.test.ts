import { describe, expect, it } from 'vitest'
import type { Topology, VHostRow, VInfoRow } from '../../types'
import { emptyTopology } from '../../types/topology'
import { buildGraph } from './buildGraph'

const vm = (vmName: string, host: string, cluster = 'C1'): VInfoRow =>
  ({ vmName, host, cluster, vcpu: 2, vramMb: 4096, poweredOn: true }) as VInfoRow
const esx = (hostName: string, cluster = 'C1'): VHostRow => ({ hostName, cluster }) as VHostRow
const build = (vinfo: VInfoRow[], vhost: VHostRow[], t: Partial<Topology> = {}) =>
  buildGraph({ vinfo, vhost, topology: { ...emptyTopology(), ...t } })
const has = (g: ReturnType<typeof build>, source: string, target: string) =>
  g.links.some((l) => l.source === source && l.target === target)
const ds = (name: string, type = 'VMFS', clusterName = '') => ({
  vcenter: 'vc',
  name,
  type,
  clusterName,
  hosts: [],
})
const disk = (vmName: string, host: string, datastore: string, capacityMib = 1024) => ({
  vcenter: 'vc',
  host,
  vmName,
  datastore,
  capacityMib,
})

describe('buildGraph', () => {
  it('links cluster -> host -> vm', () => {
    const g = build([vm('a', 'h1')], [esx('h1')])
    expect(has(g, 'cluster:C1', 'host:h1')).toBe(true)
    expect(has(g, 'host:h1', 'vm:h1|a')).toBe(true)
    expect(g.nodes.find((n) => n.id === 'vm:h1|a')).toMatchObject({
      cluster: 'C1',
      vramGiB: 4,
      vcpu: 2,
    })
  })

  it('keeps two VMs with the same name on different hosts apart', () => {
    const g = build([vm('a', 'h1'), vm('a', 'h2')], [esx('h1'), esx('h2')])
    expect(g.nodes.filter((n) => n.type === 'vm').map((n) => n.id)).toEqual(['vm:h1|a', 'vm:h2|a'])
  })

  it('links a vSAN datastore to its cluster and to the VMs with a disk on it', () => {
    const g = build([vm('a', 'h1')], [esx('h1')], {
      datastores: [ds('vsan1', 'vSAN', 'C1')],
      vmDisks: [disk('a', 'h1', 'vsan1')],
    })
    expect(has(g, 'cluster:C1', 'ds:vc|vsan1')).toBe(true)
    expect(has(g, 'ds:vc|vsan1', 'vm:h1|a')).toBe(true)
  })

  it('drops datastores no imported VM uses', () => {
    const g = build([vm('a', 'h1')], [esx('h1')], { datastores: [ds('unused')] })
    expect(g.nodes.some((n) => n.type === 'datastore')).toBe(false)
  })

  it('creates one VLAN node per switch and VLAN id', () => {
    const g = build([vm('a', 'h1')], [esx('h1')], {
      switches: [
        { vcenter: 'vc', name: 'dvs1', distributed: true, hosts: ['h1'] },
        { vcenter: 'vc', name: 'dvs2', distributed: true, hosts: ['h1'] },
      ],
      portgroups: [
        { vcenter: 'vc', name: 'pg1', switchName: 'dvs1', host: null, vlan: 100 },
        { vcenter: 'vc', name: 'pg2', switchName: 'dvs2', host: null, vlan: 100 },
      ],
      vmNics: [{ vcenter: 'vc', host: 'h1', vmName: 'a', portgroup: 'pg1', switchName: 'dvs1' }],
    })
    expect(g.nodes.filter((n) => n.type === 'vlan')).toHaveLength(2)
    expect(has(g, 'pg:vc|sw:vc|dvs1|pg1', 'vm:h1|a')).toBe(true)
  })

  it('links VMkernel port groups to their host', () => {
    const g = build([vm('a', 'h1')], [esx('h1')], {
      switches: [{ vcenter: 'vc', name: 'vSwitch0', distributed: false, hosts: ['h1'] }],
      portgroups: [{ vcenter: 'vc', name: 'mgmt', switchName: 'vSwitch0', host: 'h1', vlan: null }],
      vmks: [{ vcenter: 'vc', host: 'h1', portgroup: 'mgmt', ip: '', subnetMask: '' }],
    })
    expect(has(g, 'pg:vc|sw:vc|h1|vSwitch0|mgmt', 'host:h1')).toBe(true)
    expect(has(g, 'sw:vc|h1|vSwitch0', 'host:h1')).toBe(true)
  })

  it('links lun -> hba -> host only for FC/iSCSI adapters', () => {
    const lun = (disk: string, adapters: string[]) => ({
      vcenter: 'vc',
      host: 'h1',
      datastore: 'd1',
      disk,
      vendor: '',
      model: '',
      adapters,
    })
    const g = build([vm('a', 'h1')], [esx('h1')], {
      datastores: [ds('d1')],
      vmDisks: [disk('a', 'h1', 'd1')],
      hbas: [
        { vcenter: 'vc', host: 'h1', device: 'vmhba1', type: 'Fibre Channel' },
        { vcenter: 'vc', host: 'h1', device: 'vmhba0', type: 'Block SCSI' },
      ],
      luns: [lun('naa.1', ['vmhba1']), lun('naa.2', ['vmhba0'])],
    })
    expect(has(g, 'lun:vc|naa.1', 'hba:vc|h1|vmhba1')).toBe(true)
    expect(has(g, 'hba:vc|h1|vmhba1', 'host:h1')).toBe(true)
    expect(has(g, 'lun:vc|naa.1', 'ds:vc|d1')).toBe(true)
    expect(g.nodes.some((n) => n.id === 'hba:vc|h1|vmhba0')).toBe(false)
  })

  it('sums vDisk capacity into diskGiB', () => {
    const g = build([vm('a', 'h1')], [esx('h1')], {
      datastores: [ds('d1')],
      vmDisks: [disk('a', 'h1', 'd1', 2048), disk('a', 'h1', 'd1', 1024)],
    })
    expect(g.nodes.find((n) => n.id === 'vm:h1|a')?.diskGiB).toBe(3)
  })

  it('builds cluster/host/vm only when topology is empty', () => {
    const g = build([vm('a', 'h1')], [esx('h1')])
    expect(g.nodes.map((n) => n.type).sort()).toEqual(['cluster', 'host', 'vm'])
  })
})
