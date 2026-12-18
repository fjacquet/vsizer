import { adjacency, walk } from './dependencies'
import type { DependencyGraph, GraphNodeType } from './types'

const COMPUTE: ReadonlySet<GraphNodeType> = new Set(['cluster', 'host', 'vm'])

export function filterByClusters(
  graph: DependencyGraph,
  clusters: ReadonlySet<string>,
): DependencyGraph {
  const type = new Map(graph.nodes.map((n) => [n.id, n.type]))
  const isInfra = (id: string) => {
    const t = type.get(id)
    return t !== undefined && !COMPUTE.has(t)
  }
  const kept = new Set(
    graph.nodes
      .filter((n) => COMPUTE.has(n.type) && n.cluster && clusters.has(n.cluster))
      .map((n) => n.id),
  )
  const { back } = adjacency(graph)
  for (const id of [...kept]) for (const u of walk(id, back, isInfra)) kept.add(u)
  return {
    nodes: graph.nodes.filter((n) => kept.has(n.id)),
    links: graph.links.filter((l) => kept.has(l.source) && kept.has(l.target)),
  }
}
