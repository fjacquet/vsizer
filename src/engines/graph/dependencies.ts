import type { DependencyGraph } from './types'

function adjacency(graph: DependencyGraph) {
  const fwd = new Map<string, string[]>()
  const back = new Map<string, string[]>()
  for (const { source, target } of graph.links) {
    fwd.set(source, [...(fwd.get(source) ?? []), target])
    back.set(target, [...(back.get(target) ?? []), source])
  }
  return { fwd, back }
}

/** Strict one-direction BFS; `accept` decides which nodes are visited and expanded. */
export function walk(
  start: string,
  next: Map<string, string[]>,
  accept: (id: string) => boolean = () => true,
): Set<string> {
  const seen = new Set<string>()
  const queue = [start]
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const n of next.get(id) ?? []) {
      if (n === start || seen.has(n) || !accept(n)) continue
      seen.add(n)
      queue.push(n)
    }
  }
  return seen
}

export function dependencies(
  graph: DependencyGraph,
  id: string,
): { upstream: Set<string>; downstream: Set<string> } {
  const { fwd, back } = adjacency(graph)
  return { upstream: walk(id, back), downstream: walk(id, fwd) }
}

export { adjacency }
