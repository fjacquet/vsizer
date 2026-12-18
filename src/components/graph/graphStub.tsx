import type { GraphProps } from './GraphView'

/** Accessors received per render, so tests can assert identity stability. */
export const seenAccessors: GraphProps['nodeLabel'][] = []

function Stub({ kind, data, dark, nodeLabel, onNodeClick }: GraphProps & { kind: string }) {
  seenAccessors.push(nodeLabel)
  return (
    <div data-testid={`stub-${kind}`} data-dark={String(dark)}>
      {data.nodes.map((n) => (
        <button key={n.id} type="button" data-label={nodeLabel(n)} onClick={() => onNodeClick(n)}>
          {n.name}
        </button>
      ))}
    </div>
  )
}

/** Test doubles for the lazy renderers: one button per node. */
export const Stub2D = (p: GraphProps) => <Stub kind="2d" {...p} />
export const Stub3D = (p: GraphProps) => <Stub kind="3d" {...p} />
