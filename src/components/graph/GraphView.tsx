import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildGraph } from '../../engines/graph/buildGraph'
import { dependencies } from '../../engines/graph/dependencies'
import { filterByClusters } from '../../engines/graph/filter'
import type { DependencyGraph, GraphNode, GraphNodeType } from '../../engines/graph/types'
import {
  DIM_COLOR,
  LAYER_ORDER,
  layerOffset,
  NODE_COLORS,
  NODE_SHAPES,
  type NodeShape,
  nodeSize,
  type VmMetric,
} from '../../engines/graph/visual'
import { useDatasetStore } from '../../store/datasetStore'
import { escapeHtml } from '../../utils/escapeHtml'

export interface GraphProps {
  data: DependencyGraph
  width: number
  height: number
  dark: boolean
  nodeColor: (n: GraphNode) => string
  nodeVal: (n: GraphNode) => number
  nodeLabel: (n: GraphNode) => string
  onNodeClick: (n: GraphNode | null) => void
}

const Graph3D = lazy(() => import('./Graph3D'))
const Graph2D = lazy(() => import('./Graph2D'))

const LAYER_SPACING = 60
const OFF_COLOR = '#9ca3af'
const METRICS: { key: VmMetric; label: 'vcpu' | 'vram' | 'storage' }[] = [
  { key: 'vcpu', label: 'vcpu' },
  { key: 'vramGiB', label: 'vram' },
  { key: 'diskGiB', label: 'storage' },
]

const SHAPE_PATHS: Record<NodeShape, string> = {
  circle: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z',
  square: 'M4 4h16v16H4z',
  hexagon: 'M12 2l9 5v10l-9 5l-9-5V7z',
  cylinder: 'M5 6c0-2 14-2 14 0v12c0 2-14 2-14 0z',
  diamond: 'M12 2l10 10l-10 10L2 12z',
  triangle: 'M12 3l10 18H2z',
  bar: 'M2 9h20v6H2z',
  triangleDown: 'M12 21L2 3h20z',
  ring: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8z',
}

function typeCounts(ids: Set<string>, byId: Map<string, GraphNode>) {
  const counts = new Map<GraphNodeType, number>()
  for (const id of ids) {
    const type = byId.get(id)?.type
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  return LAYER_ORDER.filter((type) => counts.has(type)).map((type) => ({
    type,
    count: counts.get(type) ?? 0,
  }))
}

/** Interactive dependency graph (ADR-0022). All state is local React state; nothing persists. */
export function GraphView() {
  const { t } = useTranslation('dashboard')
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const root = document.documentElement
    const mo = new MutationObserver(() => setDark(root.classList.contains('dark')))
    mo.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  const vinfo = useDatasetStore((s) => s.vinfo)
  const vhost = useDatasetStore((s) => s.vhost)
  const topology = useDatasetStore((s) => s.topology)

  const [renderer, setRenderer] = useState<'2d' | '3d'>('3d')
  const [metric, setMetric] = useState<VmMetric>('vcpu')
  const [layers, setLayers] = useState(true)
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const full = useMemo(() => buildGraph({ vinfo, vhost, topology }), [vinfo, vhost, topology])
  const clusterNames = useMemo(
    () =>
      full.nodes
        .filter((n) => n.type === 'cluster')
        .map((n) => n.name)
        .sort(),
    [full],
  )
  const graph = useMemo(
    () => filterByClusters(full, new Set(clusterNames.filter((c) => !off.has(c)))),
    [full, clusterNames, off],
  )
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph])
  const selected = selectedId ? (byId.get(selectedId) ?? null) : null
  const deps = useMemo(
    () => (selected ? dependencies(graph, selected.id) : null),
    [graph, selected],
  )

  const present = useMemo(() => new Set(graph.nodes.map((n) => n.type)), [graph])
  const missing = LAYER_ORDER.filter((type) => !present.has(type))
  const hasDisk = useMemo(
    () => full.nodes.some((n) => n.type === 'vm' && (n.diskGiB ?? 0) > 0),
    [full],
  )
  const maxMetric = useMemo(
    () => Math.max(0, ...graph.nodes.filter((n) => n.type === 'vm').map((n) => n[metric] ?? 0)),
    [graph, metric],
  )

  // The library mutates nodes/links (positions, resolved link ends): hand it fresh copies.
  const data = useMemo<DependencyGraph>(
    () => ({
      nodes: graph.nodes.map((n) => {
        const pos = layers ? layerOffset(n.type, LAYER_SPACING) : undefined
        if (pos === undefined) return { ...n }
        return renderer === '3d' ? { ...n, fz: pos } : { ...n, fy: -pos }
      }),
      links: graph.links.map((l) => ({ ...l })),
    }),
    [graph, layers, renderer],
  )

  const nodeColor = useCallback(
    (n: GraphNode): string => {
      if (
        deps &&
        selected &&
        n.id !== selected.id &&
        !deps.upstream.has(n.id) &&
        !deps.downstream.has(n.id)
      ) {
        return DIM_COLOR
      }
      return n.type === 'vm' && n.poweredOn === false ? OFF_COLOR : NODE_COLORS[n.type]
    },
    [deps, selected],
  )
  const nodeVal = useCallback((n: GraphNode) => nodeSize(n, metric, maxMetric), [metric, maxMetric])
  const nodeLabel = useCallback(
    (n: GraphNode) => {
      let label = `<b>${escapeHtml(n.name)}</b><br/>${escapeHtml(t(`graph.types.${n.type}`))}`
      if (n.type === 'vm') {
        const figs = [
          n.vcpu !== undefined && `${t('graph.metric.vcpu')} ${n.vcpu}`,
          n.vramGiB !== undefined && `${t('graph.metric.vram')} ${Math.round(n.vramGiB)} GiB`,
          n.diskGiB !== undefined && `${t('graph.metric.storage')} ${Math.round(n.diskGiB)} GiB`,
        ].filter(Boolean)
        if (figs.length) label += `<br/>${escapeHtml(figs.join(' · '))}`
      }
      return label
    },
    [t],
  )

  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 800, height: 600 })
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect
      if (r && r.width > 0 && r.height > 0) setSize({ width: r.width, height: r.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const Renderer = renderer === '3d' ? Graph3D : Graph2D
  const btn = (active: boolean) =>
    `rounded px-2 py-1 text-xs transition-colors ${
      active
        ? 'bg-primary-100 text-primary-900 dark:bg-primary-700 dark:text-slate-100'
        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
    }`

  return (
    <section className="flex flex-col gap-3 text-sm text-slate-700 dark:text-slate-200">
      <div className="flex flex-wrap items-center gap-4 rounded-md border border-slate-200 bg-white p-3 dark:border-surface-700 dark:bg-surface-800">
        <div className="flex items-center gap-1 rounded-md border border-slate-200 p-0.5 dark:border-surface-700">
          {(['2d', '3d'] as const).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={renderer === r}
              onClick={() => setRenderer(r)}
              className={btn(renderer === r)}
            >
              {t(`graph.renderer.${r}`)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          {t('graph.metric.label')}
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as VmMetric)}
            className="rounded border border-slate-200 bg-white px-1 py-0.5 dark:border-surface-700 dark:bg-surface-900"
          >
            {METRICS.map((m) => (
              <option key={m.key} value={m.key} disabled={m.key === 'diskGiB' && !hasDisk}>
                {t(`graph.metric.${m.label}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={layers} onChange={(e) => setLayers(e.target.checked)} />
          {t('graph.layers')}
        </label>
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="sr-only">{t('graph.clusters')}</legend>
          {clusterNames.map((c) => (
            <label key={c} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={!off.has(c)}
                onChange={() =>
                  setOff((prev) => {
                    const next = new Set(prev)
                    if (!next.delete(c)) next.add(c)
                    return next
                  })
                }
              />
              {c}
            </label>
          ))}
        </fieldset>
      </div>

      <ul className="flex flex-wrap gap-3 text-xs">
        {LAYER_ORDER.map((type) => (
          <li key={type} className="flex items-center gap-1">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d={SHAPE_PATHS[NODE_SHAPES[type]]}
                fill={NODE_COLORS[type]}
                fillRule="evenodd"
              />
            </svg>
            {t(`graph.types.${type}`)}
          </li>
        ))}
      </ul>
      {missing.length > 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('graph.unavailable', { layers: missing.map((m) => t(`graph.types.${m}`)).join(', ') })}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row">
        <div
          ref={box}
          className="h-[70vh] min-h-96 flex-1 overflow-hidden rounded-md border border-slate-200 bg-white dark:border-surface-700 dark:bg-surface-900"
        >
          {graph.nodes.length === 0 ? (
            <p className="p-4">{t('graph.empty')}</p>
          ) : (
            <Suspense fallback={null}>
              <Renderer
                data={data}
                width={size.width}
                height={size.height}
                dark={dark}
                nodeColor={nodeColor}
                nodeVal={nodeVal}
                nodeLabel={nodeLabel}
                onNodeClick={(n) => setSelectedId(n?.id ?? null)}
              />
            </Suspense>
          )}
        </div>
        {selected && deps ? (
          <aside
            data-testid="graph-panel"
            className="w-full rounded-md border border-slate-200 bg-white p-3 lg:w-64 dark:border-surface-700 dark:bg-surface-800"
          >
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">{selected.name}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t(`graph.types.${selected.type}`)}
            </p>
            {selected.type === 'vm' ? (
              <p className="mt-1 text-xs">
                {t('graph.metric.vcpu')} {selected.vcpu ?? 0} · {t('graph.metric.vram')}{' '}
                {Math.round(selected.vramGiB ?? 0)} GiB · {t('graph.metric.storage')}{' '}
                {Math.round(selected.diskGiB ?? 0)} GiB
              </p>
            ) : null}
            {(
              [
                ['upstream', deps.upstream],
                ['downstream', deps.downstream],
              ] as const
            ).map(([key, ids]) => (
              <div key={key} className="mt-2">
                <h4 className="font-medium">{t(`graph.${key}`)}</h4>
                <ul className="text-xs">
                  {typeCounts(ids, byId).map(({ type, count }) => (
                    <li key={type}>
                      {count} {t(`graph.types.${type}`)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </aside>
        ) : null}
      </div>
    </section>
  )
}
