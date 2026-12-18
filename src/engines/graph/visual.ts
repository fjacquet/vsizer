import type { GraphNode, GraphNodeType } from './types'

export type VmMetric = 'vcpu' | 'vramGiB' | 'diskGiB'
export type NodeShape =
  | 'circle'
  | 'square'
  | 'hexagon'
  | 'cylinder'
  | 'diamond'
  | 'triangle'
  | 'bar'
  | 'triangleDown'
  | 'ring'

/** Top -> bottom. */
export const LAYER_ORDER: readonly GraphNodeType[] = [
  'vlan',
  'portgroup',
  'vm',
  'datastore',
  'storage',
  'storageAdapter',
  'host',
  'switch',
  'cluster',
]

export const NODE_COLORS: Record<GraphNodeType, string> = {
  cluster: '#7c3aed',
  host: '#2563eb',
  vm: '#10b981',
  datastore: '#f59e0b',
  storage: '#dc2626',
  storageAdapter: '#db2777',
  switch: '#0891b2',
  portgroup: '#65a30d',
  vlan: '#78716c',
}

export const NODE_SHAPES: Record<GraphNodeType, NodeShape> = {
  vm: 'circle',
  host: 'square',
  cluster: 'hexagon',
  datastore: 'cylinder',
  storage: 'diamond',
  storageAdapter: 'triangle',
  switch: 'bar',
  portgroup: 'triangleDown',
  vlan: 'ring',
}

const FIXED_SIZE: Record<Exclude<GraphNodeType, 'vm'>, number> = {
  cluster: 30,
  host: 18,
  datastore: 12,
  storage: 8,
  storageAdapter: 6,
  switch: 10,
  portgroup: 8,
  vlan: 6,
}

export function nodeSize(node: GraphNode, metric: VmMetric, maxMetric: number): number {
  if (node.type !== 'vm') return FIXED_SIZE[node.type]
  return maxMetric > 0 ? 1 + (40 * (node[metric] ?? 0)) / maxMetric : 1
}

export function layerOffset(type: GraphNodeType, spacing: number): number {
  return ((LAYER_ORDER.length - 1) / 2 - LAYER_ORDER.indexOf(type)) * spacing
}

/** Colour for nodes outside the selected node's dependency sets (rendered at low opacity). */
export const DIM_COLOR = '#94a3b8'
