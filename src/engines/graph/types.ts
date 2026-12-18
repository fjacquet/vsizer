export type GraphNodeType =
  | 'cluster'
  | 'host'
  | 'vm'
  | 'datastore'
  | 'storage'
  | 'storageAdapter'
  | 'switch'
  | 'portgroup'
  | 'vlan'

export interface GraphNode {
  id: string
  type: GraphNodeType
  name: string
  cluster?: string
  vcpu?: number
  vramGiB?: number
  diskGiB?: number
  poweredOn?: boolean
}

/** Provider -> consumer. */
export interface GraphLink {
  source: string
  target: string
}

export interface DependencyGraph {
  nodes: GraphNode[]
  links: GraphLink[]
}
