/** Topology rows parsed from the extra RVTools tabs (ADR-0022). `vcenter` = `VI SDK Server`. */
export interface VmDiskRow {
  vcenter: string
  host: string
  vmName: string
  datastore: string
  capacityMib: number
}
export interface VmNicRow {
  vcenter: string
  host: string
  vmName: string
  portgroup: string
  switchName: string
}
export interface DatastoreRow {
  vcenter: string
  name: string
  type: string
  clusterName: string
  hosts: string[]
}
/** `host` null = distributed port group. */
export interface PortgroupRow {
  vcenter: string
  name: string
  switchName: string
  host: string | null
  vlan: number | null
}
export interface SwitchRow {
  vcenter: string
  name: string
  distributed: boolean
  hosts: string[]
}
export interface VmkRow {
  vcenter: string
  host: string
  portgroup: string
  ip: string
  subnetMask: string
}
export interface HbaRow {
  vcenter: string
  host: string
  device: string
  type: string
}
export interface LunRow {
  vcenter: string
  host: string
  datastore: string
  disk: string
  vendor: string
  model: string
  adapters: string[]
}
export interface Topology {
  vmDisks: VmDiskRow[]
  vmNics: VmNicRow[]
  datastores: DatastoreRow[]
  portgroups: PortgroupRow[]
  switches: SwitchRow[]
  vmks: VmkRow[]
  hbas: HbaRow[]
  luns: LunRow[]
}

export const emptyTopology = (): Topology => ({
  vmDisks: [],
  vmNics: [],
  datastores: [],
  portgroups: [],
  switches: [],
  vmks: [],
  hbas: [],
  luns: [],
})
