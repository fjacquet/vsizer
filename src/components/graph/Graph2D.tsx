import ForceGraph2D from 'react-force-graph-2d'
import type { GraphNode } from '../../engines/graph/types'
import { DIM_COLOR, NODE_SHAPES, type NodeShape } from '../../engines/graph/visual'
import type { GraphProps } from './GraphView'

const REL_SIZE = 4

function outline(ctx: CanvasRenderingContext2D, shape: NodeShape, x: number, y: number, r: number) {
  ctx.beginPath()
  const poly = (pts: [number, number][]) => {
    for (const [px, py] of pts) ctx.lineTo(x + px * r, y + py * r)
    ctx.closePath()
  }
  switch (shape) {
    case 'square':
      ctx.rect(x - r, y - r, 2 * r, 2 * r)
      break
    case 'hexagon':
      poly([
        [0, -1],
        [0.87, -0.5],
        [0.87, 0.5],
        [0, 1],
        [-0.87, 0.5],
        [-0.87, -0.5],
      ])
      break
    case 'cylinder':
      ctx.roundRect(x - r * 0.8, y - r, r * 1.6, 2 * r, r * 0.4)
      break
    case 'diamond':
      poly([
        [0, -1.2],
        [1.2, 0],
        [0, 1.2],
        [-1.2, 0],
      ])
      break
    case 'triangle':
      poly([
        [0, -1.1],
        [1, 0.9],
        [-1, 0.9],
      ])
      break
    case 'triangleDown':
      poly([
        [0, 1.1],
        [1, -0.9],
        [-1, -0.9],
      ])
      break
    case 'bar':
      ctx.rect(x - r * 1.4, y - r * 0.4, r * 2.8, r * 0.8)
      break
    default: // circle, ring
      ctx.arc(x, y, r, 0, 2 * Math.PI)
  }
}

export default function Graph2D(p: GraphProps) {
  const radius = (n: GraphNode) => Math.sqrt(p.nodeVal(n)) * REL_SIZE
  return (
    <ForceGraph2D
      graphData={p.data}
      width={p.width}
      height={p.height}
      backgroundColor={p.dark ? '#0f172a' : '#ffffff'}
      linkColor={() => (p.dark ? '#475569' : '#cbd5e1')}
      nodeVal={(n) => p.nodeVal(n as GraphNode)}
      nodeLabel={(n) => p.nodeLabel(n as GraphNode)}
      nodeCanvasObject={(n, ctx) => {
        const node = n as GraphNode & { x: number; y: number }
        const color = p.nodeColor(node)
        const shape = NODE_SHAPES[node.type]
        outline(ctx, shape, node.x, node.y, radius(node))
        ctx.globalAlpha = color === DIM_COLOR ? 0.25 : 1
        if (shape === 'ring') {
          ctx.lineWidth = radius(node) * 0.35
          ctx.strokeStyle = color
          ctx.stroke()
        } else {
          ctx.fillStyle = color
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }}
      nodePointerAreaPaint={(n, color, ctx) => {
        const node = n as GraphNode & { x: number; y: number }
        outline(ctx, NODE_SHAPES[node.type], node.x, node.y, radius(node))
        ctx.fillStyle = color
        ctx.fill()
      }}
      onNodeClick={(n) => p.onNodeClick(n as GraphNode)}
      onBackgroundClick={() => p.onNodeClick(null)}
    />
  )
}
