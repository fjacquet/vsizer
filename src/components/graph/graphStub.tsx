import type { GraphProps } from './GraphView'

function Stub({ kind, data, dark, nodeLabel, onNodeClick }: GraphProps & { kind: string }) {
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
