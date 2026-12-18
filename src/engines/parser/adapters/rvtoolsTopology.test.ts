import { describe, expect, it } from 'vitest'
import { buildXlsxBuffer } from '../../../test/fixtures/buildXlsx'
import { emptyTopology } from '../../../types/topology'
import { parseXlsx } from '../parseXlsx'
import { adaptRvtoolsTopology } from './rvtoolsTopology'

const topo = (sheets: Record<string, ReadonlyArray<ReadonlyArray<unknown>>>) =>
  adaptRvtoolsTopology(parseXlsx(buildXlsxBuffer(sheets)))

describe('adaptRvtoolsTopology', () => {
  it('parses vDisk datastore from the bracketed path', () => {
    const t = topo({
      vDisk: [
        ['VM', 'Host', 'Path', 'Capacity MiB'],
        ['vm-a', 'esx-1', '[vsan-ds-01] vm-a/vm-a.vmdk', 2048],
      ],
    })
    expect(t.vmDisks).toEqual([
      { vcenter: '', host: 'esx-1', vmName: 'vm-a', datastore: 'vsan-ds-01', capacityMib: 2048 },
    ])
  })

  it('skips vDisk rows whose path has no datastore', () => {
    const t = topo({
      vDisk: [
        ['VM', 'Host', 'Path', 'Capacity MiB'],
        ['vm-a', 'esx-1', '', 1],
        ['vm-a', 'esx-1', 'vm-a.vmdk', 1],
        ['vm-a', 'esx-1', '[] x.vmdk', 1],
      ],
    })
    expect(t.vmDisks).toEqual([])
  })

  it('reads VLAN as an integer or null', () => {
    const t = topo({
      vPort: [
        ['Host', 'Port Group', 'Switch', 'VLAN'],
        ['h', 'a', 's', 120],
        ['h', 'b', 's', '0'],
        ['h', 'c', 's', '100-200'],
        ['h', 'd', 's', ''],
        ['h', 'e', 's', 'trunk'],
      ],
    })
    expect(t.portgroups.map((p) => p.vlan)).toEqual([120, 0, null, null, null])
  })

  it('splits dvSwitch host members and vDatastore hosts on commas, trimmed', () => {
    const t = topo({
      dvSwitch: [
        ['Switch', 'Host members'],
        ['dvs1', 'esx-1, esx-2 ,esx-3'],
      ],
      vDatastore: [
        ['Name', 'Type', 'Cluster name', 'Hosts'],
        ['ds1', 'VMFS', 'cl1', 'esx-1,  esx-2'],
      ],
    })
    expect(t.switches[0]).toMatchObject({ distributed: true, hosts: ['esx-1', 'esx-2', 'esx-3'] })
    expect(t.datastores[0]).toMatchObject({ clusterName: 'cl1', hosts: ['esx-1', 'esx-2'] })
  })

  it('marks dvPort port groups distributed (host null) and vPort ones per host', () => {
    const t = topo({
      dvPort: [
        ['Port', 'Switch', 'VLAN'],
        ['dvpg', 'dvs1', 10],
      ],
      vPort: [
        ['Host', 'Port Group', 'Switch', 'VLAN'],
        ['esx-1', 'VM Network', 'vSwitch0', 0],
      ],
      vSwitch: [
        ['Host', 'Switch'],
        ['esx-1', 'vSwitch0'],
        ['esx-2', 'vSwitch0'],
      ],
    })
    expect(t.portgroups).toEqual([
      { vcenter: '', name: 'dvpg', switchName: 'dvs1', host: null, vlan: 10 },
      { vcenter: '', name: 'VM Network', switchName: 'vSwitch0', host: 'esx-1', vlan: 0 },
    ])
    expect(t.switches).toEqual([
      { vcenter: '', name: 'vSwitch0', distributed: false, hosts: ['esx-1'] },
      { vcenter: '', name: 'vSwitch0', distributed: false, hosts: ['esx-2'] },
    ])
  })

  it('extracts adapters from vMultiPath paths', () => {
    const t = topo({
      vMultiPath: [
        ['Host', 'Datastore', 'Disk', 'Vendor', 'Model', 'Path 1', 'Path 2', 'Path 3'],
        [
          'esx-1',
          'ds1',
          'naa.1',
          'DGC     ',
          'VRAID ',
          'vmhba2:C0:T0:L1',
          'vmhba3:C0:T1:L1',
          'vmhba2:C0:T2:L1',
        ],
      ],
    })
    expect(t.luns[0]).toMatchObject({
      vendor: 'DGC',
      model: 'VRAID',
      adapters: ['vmhba2', 'vmhba3'],
    })
  })

  it('reads VI SDK Server as vcenter, empty string when absent', () => {
    const t = topo({
      vHBA: [
        ['Host', 'Device', 'Type', 'VI SDK Server'],
        ['esx-1', 'vmhba2', 'Fibre Channel', 'vc1.local'],
      ],
      vSC_VMK: [
        ['Host', 'Port Group', 'IP Address', 'Subnet mask'],
        ['esx-1', 'Mgmt', '10.0.0.1', '255.255.255.0'],
      ],
    })
    expect(t.hbas[0]?.vcenter).toBe('vc1.local')
    expect(t.vmks[0]).toEqual({
      vcenter: '',
      host: 'esx-1',
      portgroup: 'Mgmt',
      ip: '10.0.0.1',
      subnetMask: '255.255.255.0',
    })
  })

  it('reads vNetwork rows', () => {
    const t = topo({
      vNetwork: [
        ['VM', 'Host', 'Network', 'Switch'],
        ['vm-a', 'esx-1', 'VM Network', 'vSwitch0'],
      ],
    })
    expect(t.vmNics).toEqual([
      {
        vcenter: '',
        host: 'esx-1',
        vmName: 'vm-a',
        portgroup: 'VM Network',
        switchName: 'vSwitch0',
      },
    ])
  })

  it('returns emptyTopology() when none of the tabs exist', () => {
    expect(topo({ vInfo: [['VM'], ['a']] })).toEqual(emptyTopology())
  })
})
