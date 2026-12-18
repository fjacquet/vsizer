import { describe, expect, it } from 'vitest'
import { dependencies } from './dependencies'
import { filterByClusters } from './filter'
import type { DependencyGraph, GraphNode, GraphNodeType } from './types'
import { layerOffset, NODE_COLORS, NODE_SHAPES, nodeSize } from './visual'

const n = (id: string, type: GraphNodeType, cluster?: string, extra: Partial<GraphNode> = {}) =>
  ({ id, type, name: id, cluster, ...extra }) as GraphNode
const L = (source: string, target: string) => ({ source, target })

// Two clusters, shared datastore ds1, host h1 with full infra chain.
const graph: DependencyGraph = {
  nodes: [
    n('cl1', 'cluster', 'C1'),
    n('cl2', 'cluster', 'C2'),
    n('h1', 'host', 'C1'),
    n('h2', 'host', 'C1'),
    n('h3', 'host', 'C2'),
    n('v1', 'vm', 'C1'),
    n('v2', 'vm', 'C2'),
    n('ds1', 'datastore'),
    n('lun1', 'storage'),
    n('hba1', 'storageAdapter'),
    n('sw1', 'switch'),
    n('pg1', 'portgroup'),
    n('vlan1', 'vlan'),
  ],
  links: [
    L('cl1', 'h1'),
    L('cl1', 'h2'),
    L('cl2', 'h3'),
    L('h1', 'v1'),
    L('h3', 'v2'),
    L('ds1', 'v1'),
    L('ds1', 'v2'),
    L('lun1', 'ds1'),
    L('lun1', 'hba1'),
    L('hba1', 'h1'),
    L('sw1', 'h1'),
    L('sw1', 'pg1'),
    L('vlan1', 'pg1'),
    L('pg1', 'h1'),
  ],
}

describe('dependencies', () => {
  it('host: strict upstream and downstream, no siblings or VM datastores', () => {
    const { upstream, downstream } = dependencies(graph, 'h1')
    expect([...upstream].sort()).toEqual(['cl1', 'hba1', 'lun1', 'pg1', 'sw1', 'vlan1'])
    expect([...downstream]).toEqual(['v1'])
  })

  it('datastore', () => {
    const { upstream, downstream } = dependencies(graph, 'ds1')
    expect([...upstream]).toEqual(['lun1'])
    expect([...downstream].sort()).toEqual(['v1', 'v2'])
  })
})

describe('filterByClusters', () => {
  it('keeps shared datastore but drops links to hidden VMs', () => {
    const g = filterByClusters(graph, new Set(['C1']))
    const ids = g.nodes.map((x) => x.id)
    expect(ids).toContain('ds1')
    expect(ids).toContain('lun1')
    expect(ids).not.toContain('v2')
    expect(ids).not.toContain('h3')
    expect(g.links.some((l) => l.target === 'v2')).toBe(false)
    expect(g.links).toContainEqual(L('ds1', 'v1'))
  })

  it('empty set gives empty graph', () => {
    expect(filterByClusters(graph, new Set())).toEqual({ nodes: [], links: [] })
  })
})

describe('visual', () => {
  it('nodeSize scales VMs and handles max 0', () => {
    const vm = n('v', 'vm', 'C1', { vcpu: 8 })
    expect(nodeSize(vm, 'vcpu', 8)).toBe(41)
    expect(nodeSize(vm, 'vcpu', 0)).toBe(1)
    expect(nodeSize(n('h', 'host'), 'vcpu', 8)).toBeGreaterThan(1)
  })

  it('layerOffset is centred', () => {
    expect(Math.sign(layerOffset('vm', 100))).toBe(-Math.sign(layerOffset('cluster', 100)))
  })

  it('NODE_SHAPES gives every node type a distinct shape', () => {
    expect(new Set(Object.values(NODE_SHAPES)).size).toBe(9)
    expect(new Set(Object.values(NODE_COLORS)).size).toBe(9)
  })
})
