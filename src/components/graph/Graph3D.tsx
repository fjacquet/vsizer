import ForceGraph3D from 'react-force-graph-3d'
import {
  BoxGeometry,
  type BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Mesh,
  MeshLambertMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TetrahedronGeometry,
  TorusGeometry,
} from 'three'
import type { GraphNode } from '../../engines/graph/types'
import { DIM_COLOR, NODE_SHAPES, type NodeShape } from '../../engines/graph/visual'
import type { GraphProps } from './GraphView'

const REL_SIZE = 4

const GEOMETRY: Record<NodeShape, (r: number) => BufferGeometry> = {
  circle: (r) => new SphereGeometry(r),
  square: (r) => new BoxGeometry(r * 1.6, r * 1.6, r * 1.6),
  hexagon: (r) => new DodecahedronGeometry(r),
  cylinder: (r) => new CylinderGeometry(r, r, r * 1.6),
  diamond: (r) => new OctahedronGeometry(r),
  triangle: (r) => new ConeGeometry(r, r * 1.6),
  bar: (r) => new BoxGeometry(r * 2.4, r * 0.6, r * 0.6),
  triangleDown: (r) => new TetrahedronGeometry(r),
  ring: (r) => new TorusGeometry(r, r * 0.3),
}

export default function Graph3D(p: GraphProps) {
  return (
    <ForceGraph3D
      graphData={p.data}
      width={p.width}
      height={p.height}
      backgroundColor={p.dark ? '#0f172a' : '#ffffff'}
      linkColor={() => (p.dark ? '#475569' : '#94a3b8')}
      nodeVal={(n) => p.nodeVal(n as GraphNode)}
      nodeRelSize={REL_SIZE}
      nodeLabel={(n) => p.nodeLabel(n as GraphNode)}
      nodeThreeObject={(n) => {
        const node = n as GraphNode
        const color = p.nodeColor(node)
        const dim = color === DIM_COLOR
        const radius = Math.cbrt(p.nodeVal(node)) * REL_SIZE
        return new Mesh(
          GEOMETRY[NODE_SHAPES[node.type]](radius),
          new MeshLambertMaterial({ color, transparent: dim, opacity: dim ? 0.25 : 1 }),
        )
      }}
      onNodeClick={(n) => p.onNodeClick(n as GraphNode)}
      onBackgroundClick={() => p.onNodeClick(null)}
    />
  )
}
