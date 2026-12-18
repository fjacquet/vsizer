# Dependency Graph View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A web-only, full-screen 2D/3D graph of the VMware estate (cluster, host, VM, datastore, storage, storage network, switch, port group, VLAN) where clicking a node highlights what it depends on and what depends on it.

**Architecture:** New optional RVTools tabs are parsed into a `Topology` object next to `vinfo`/`vhost` (same ingest pipeline, memory-only store). Pure engines in `src/engines/graph/` turn rows into `{ nodes, links }` (links point provider → consumer), compute upstream/downstream reachability, filter by cluster, and hold the visual constants (colours, layers, sizes). A thin React view lazy-loads `react-force-graph-2d` or `-3d`.

**Tech Stack:** React 19, TypeScript strict, Zustand, Zod 4, Vitest, `react-force-graph-2d`, `react-force-graph-3d` (three.js).

**Spec:** `docs/superpowers/specs/2026-12-18-dependency-graph-design.md`
**Throwaway spike (reference only, do not copy wholesale):** `/private/tmp/claude-501/s/573569438752/scratchpad/spike/build.cjs`, `template.html`

## Global Constraints

- Workbook data never leaves the browser; no fetch carrying parsed data (ADR-0001). Graph libs are bundled, never loaded from a CDN.
- Topology rows live in the Zustand store only, cleared by `reset()`; nothing to `localStorage`/URL (ADR-0004). Graph view state (renderer, metric, layers, cluster filter, selection) is component state.
- Nothing in the PPTX deck or the `vsizer-pptx` CLI changes.
- Untrusted strings (VM, host, port group, datastore names) are never injected as raw HTML: escape with `escapeHtml` wherever a library takes an HTML string.
- Factual wording only (ADR-0003 spirit): "Downstream: 42 VM", never "lost", "at risk".
- Every UI string through `t()` with keys in **both** `src/i18n/locales/en/dashboard.json` and `fr/dashboard.json`, under `graph.*`.
- Every new colour class has a light value and a `dark:` counterpart.
- Graph logic in `src/engines/graph/` and `src/utils/`: coverage ≥ 75 % (ADR-0005).
- New deps must pass `npm audit --audit-level=low` (ADR-0016).
- CSP stays unchanged: `script-src 'self'`, `worker-src 'self' blob:`.
- Biome style: single quotes, no semicolons, 2 spaces, 100 cols; `import type` for types; no enums.
- Run `npm run build` before every push.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; use `git commit -F <file>` for multi-line messages.

## Review Focus

1. **Workbook without the new tabs** (the repo sample, any Live Optics file): ingest output for `vinfo`/`vhost`/aggregates is unchanged, `topology` is empty, and the graph still shows cluster → host → VM with a note naming the missing layers. Tests: Task 3 step 1, Task 7 step 1.
2. **Hostile names** such as `<img src=x onerror=alert(1)>` as a VM name: shown as text in the hover label and the detail panel. Tests: Task 6 step 1, Task 7 step 1.
3. **Same VM name on two hosts or in two files**: two distinct VM nodes. Test: Task 4 step 1 (`keeps two VMs with the same name on different hosts apart`).
4. **Malformed `vDisk.Path`** (no brackets, empty, `[]`): disk row skipped, no crash. Test: Task 2 step 1.
5. **Non-numeric VLAN cells** (`"100-200"` trunk range, empty, text): `vlan: null`, never a truncated number such as `100`. Test: Task 2 step 1.

---

### Task 1: Decision records (doc-first)

**Files:**

- Create: `docs/adr/0022-dependency-graph-view.md`
- Modify: `docs/adr/README.md` (index row), `CHANGELOG.md` (`[Unreleased] → Added`), `docs/PRD.md` (§5.3 Dashboard: new graph view paragraph), `docs/superpowers/specs/2026-12-18-dependency-graph-design.md`

- [ ] **Step 1: Write ADR-0022** in the shape of ADR-0021 (Status Accepted, Date 2026-12-18, Builds on 0001/0004/0006/0012/0017; Context / numbered Decision / Consequences / Alternatives / Related). Decisions to record: amends ADR-0006 with one opt-in full-screen view; 2D + 3D toggle, both lazy; optional RVTools tabs and the column list from the spec; edge direction provider → consumer and strict two-direction reachability; identity keys (Task 4); VLAN per (switch, VLAN ID); vSAN datastore provided by its cluster; VMkernel port groups as storage network; layers on by default; Live Optics asymmetry (only cluster/host/VM). Alternatives: 3D only, 2D only, cytoscape/sigma.
- [ ] **Step 2: Fix the spec**: the line "Templates (`vInfo.Template = True`) are excluded, as on the dashboard." is wrong (the dashboard does not filter templates). Replace with "Templates stay in, as on the dashboard (same `vinfo` rows)." Also replace the "Test fixture: an anonymised…" paragraph with "Tests use synthetic workbooks built with `buildXlsxBuffer` and the verified RVTools headers; no real export is committed."
- [ ] **Step 3: Add index row, CHANGELOG entry, PRD paragraph.**
- [ ] **Step 4: Commit** `docs(adr): ADR-0022 dependency graph view`.

### Task 2: Topology types, schemas and RVTools adapter

**Files:**

- Create: `src/types/topology.ts`, `src/engines/parser/adapters/rvtoolsTopology.ts`, `src/engines/parser/adapters/rvtoolsTopology.test.ts`
- Modify: `src/types/index.ts` (re-export), `src/engines/parser/schemas.ts` (one Zod schema per row type)

**Interfaces:**

- Produces (in `src/types/topology.ts`, every row carries `vcenter` = `VI SDK Server`, `''` if absent):

```ts
export interface VmDiskRow { vcenter: string; host: string; vmName: string; datastore: string; capacityMib: number }
export interface VmNicRow { vcenter: string; host: string; vmName: string; portgroup: string; switchName: string }
export interface DatastoreRow { vcenter: string; name: string; type: string; clusterName: string; hosts: string[] }
export interface PortgroupRow { vcenter: string; name: string; switchName: string; host: string | null; vlan: number | null } // host null = distributed
export interface SwitchRow { vcenter: string; name: string; distributed: boolean; hosts: string[] }
export interface VmkRow { vcenter: string; host: string; portgroup: string; ip: string; subnetMask: string }
export interface HbaRow { vcenter: string; host: string; device: string; type: string }
export interface LunRow { vcenter: string; host: string; datastore: string; disk: string; vendor: string; model: string; adapters: string[] }
export interface Topology { vmDisks: VmDiskRow[]; vmNics: VmNicRow[]; datastores: DatastoreRow[]; portgroups: PortgroupRow[]; switches: SwitchRow[]; vmks: VmkRow[]; hbas: HbaRow[]; luns: LunRow[] }
export const emptyTopology = (): Topology
```

- Produces: `adaptRvtoolsTopology(workbook: ParsedWorkbook): Topology` — rows validated with the Zod schemas; invalid rows dropped silently (not counted in `parseErrors`, whose `sheet` union stays `'vinfo' | 'vhost'`).

Verified source columns (RVTools 4.x, exports of 2026-11-30): `vDisk`: `VM`, `Host`, `Path`, `Capacity MiB`, `VI SDK Server`. `vNetwork`: `VM`, `Host`, `Network`, `Switch`. `vDatastore`: `Name`, `Type`, `Cluster name`, `Hosts` (comma list). `dvPort`: `Port`, `Switch`, `VLAN`. `vPort`: `Host`, `Port Group`, `Switch`, `VLAN`. `dvSwitch`: `Switch`, `Host members` (comma list). `vSwitch`: `Host`, `Switch`. `vSC_VMK`: `Host`, `Port Group`, `IP Address`, `Subnet mask`. `vHBA`: `Host`, `Device`, `Type`. `vMultiPath`: `Host`, `Datastore`, `Disk`, `Vendor`, `Model`, `Path 1`…`Path 8`. Use `findSheet` + `mapColumns` + `readString`/`readNumber` as in `rvtools.ts`; `Vendor`/`Model` are space-padded, trim them.

- [ ] **Step 1: Write the failing tests** with `buildXlsxBuffer` + `parseXlsx` (pattern of `rvtools.test.ts`):
  - `parses vDisk datastore from the bracketed path`: `Path` `'[vsan-ds-01] vm-a/vm-a.vmdk'` → `datastore === 'vsan-ds-01'`, `capacityMib` from `Capacity MiB`.
  - `skips vDisk rows whose path has no datastore`: paths `''`, `'vm-a.vmdk'`, `'[] x.vmdk'` → `vmDisks` empty.
  - `reads VLAN as an integer or null`: `VLAN` cells `120` → 120, `'0'` → 0, `'100-200'` → null, `''` → null, `'trunk'` → null.
  - `splits dvSwitch host members and vDatastore hosts on commas, trimmed`.
  - `marks dvPort port groups distributed (host null) and vPort ones per host`.
  - `extracts adapters from vMultiPath paths`: `Path 1` `'vmhba2:C0:T0:L1'`, `Path 2` `'vmhba3:C0:T1:L1'` → `adapters` `['vmhba2', 'vmhba3']` (deduplicated).
  - `reads VI SDK Server as vcenter, empty string when absent`.
  - `returns emptyTopology() when none of the tabs exist`.
- [ ] **Step 2: Run** `npx vitest run src/engines/parser/adapters/rvtoolsTopology.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** types, schemas and adapter. VLAN rule: `/^\d+$/` on the trimmed string (or an integer number) → number, else `null`. Datastore rule: `/^\[([^\]]+)\]/`.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(parser): parse RVTools topology tabs (ADR-0022)`.

### Task 3: Topology through ingest and store

**Files:**

- Modify: `src/engines/parser/normalizeColumns.ts` (`ParsedDataset.topology: Topology`; RVTools → `adaptRvtoolsTopology(workbook)`, other sources → `emptyTopology()`), `src/engines/ingest.ts` (`IngestResult.topology`: per-array concat across files), `src/store/datasetStore.ts` (`topology` field, `setMergedDataset` input, `emptyState`), `src/hooks/useDatasetUpload.ts` (pass `result.topology`)
- Test: `src/engines/ingest.test.ts`, `src/store/datasetStore.test.ts` (extend existing files)

**Interfaces:**

- Consumes: `Topology`, `emptyTopology`, `adaptRvtoolsTopology` (Task 2).
- Produces: `IngestResult.topology: Topology`; `useDatasetStore.getState().topology: Topology`.

- [ ] **Step 1: Write the failing tests**: `ingest keeps vinfo/vhost/aggregates identical and topology empty for a workbook without topology tabs` (use `public/samples/rvtools-sample.xlsx` bytes or the existing fixture used by `ingest.test.ts`); `ingest concatenates topology rows from two RVTools files`; `reset clears topology`.
- [ ] **Step 2: Run** `npx vitest run src/engines/ingest.test.ts src/store/datasetStore.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the four modifications. Check every caller of `setMergedDataset` and every `IngestResult` literal in tests (`grep -rn "setMergedDataset\|replication: \[\]" src`) and add `topology`. The CLI ignores the field.
- [ ] **Step 4: Run** `npm run typecheck && npm run test:run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): carry topology rows in memory (ADR-0022)`.

### Task 4: buildGraph

**Files:**

- Create: `src/engines/graph/types.ts`, `src/engines/graph/buildGraph.ts`, `src/engines/graph/buildGraph.test.ts`

**Interfaces:**

- Consumes: `VInfoRow`, `VHostRow`, `Topology`.
- Produces:

```ts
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
export interface GraphLink {
  source: string
  target: string
} // provider -> consumer
export interface DependencyGraph {
  nodes: GraphNode[]
  links: GraphLink[]
}
export function buildGraph(input: {
  vinfo: VInfoRow[]
  vhost: VHostRow[]
  topology: Topology
}): DependencyGraph
```

ID scheme (fixed, other tasks rely on it): `cluster:<cluster>`, `host:<host>`, `vm:<host>|<vmName>`, `ds:<vc>|<name>`, `lun:<vc>|<disk>`, `hba:<vc>|<host>|<device>`, `sw:<vc>|<name>` (distributed) or `sw:<vc>|<host>|<name>` (standard), `pg:<vc>|<switchId>|<name>`, `vlan:<vc>|<switchId>|<vlan>`. Only compute nodes (`cluster`, `host`, `vm`) carry `cluster`. VM `diskGiB` = sum of that VM's `vmDisks.capacityMib` / 1024 (0 when none). `vramGiB` = `vramMb / 1024`.

Edges: cluster→host (from `vhost` and `vinfo`), host→vm, cluster→ds when `type` is `vsan` (case-insensitive) and `clusterName` is a known cluster, ds→vm per (VM, datastore) pair, lun→ds, lun→hba when the HBA `device` is in `lun.adapters` and HBA `type` matches `/fibre|fc|iscsi/i`, hba→host, sw→host (`hosts` list / standard switch host), sw→pg, vlan→pg (when `vlan !== null`), pg→vm per (VM, port group) pair, pg→host for each `vmks` row. Port group lookup for `vmNics` and `vmks`: a standard port group on the same host and switch name first, else a distributed one with that name in the same vcenter. Rows that reference an unknown VM/host are ignored. Prune: drop non-compute nodes with no link to any node in the graph after building; keep only datastores linked to a kept VM or cluster (the 245-datastore vCenter list case). Deduplicate links by `source>target`.

- [ ] **Step 1: Write the failing tests** (small hand-built inputs, no xlsx):
  - `links cluster -> host -> vm`.
  - `keeps two VMs with the same name on different hosts apart` → two `vm:` ids.
  - `links a vSAN datastore to its cluster and to the VMs with a disk on it`.
  - `drops datastores no imported VM uses`.
  - `creates one VLAN node per switch and VLAN id` (VLAN 100 on two switches → two nodes).
  - `links VMkernel port groups to their host`.
  - `links lun -> hba -> host only for FC/iSCSI adapters` (a `Block SCSI` HBA gets no node).
  - `sums vDisk capacity into diskGiB`.
  - `builds cluster/host/vm only when topology is empty`.
- [ ] **Step 2: Run** `npx vitest run src/engines/graph/buildGraph.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `buildGraph`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(graph): build dependency graph from rows (ADR-0022)`.

### Task 5: Dependencies, cluster filter, visual constants, escapeHtml

**Files:**

- Create: `src/engines/graph/dependencies.ts`, `src/engines/graph/filter.ts`, `src/engines/graph/visual.ts`, `src/utils/escapeHtml.ts`, each with a `.test.ts`

**Interfaces:**

- Consumes: `DependencyGraph`, `GraphNode`, `GraphNodeType` (Task 4).
- Produces:

```ts
export function dependencies(graph: DependencyGraph, id: string): { upstream: Set<string>; downstream: Set<string> } // excludes id itself
export function filterByClusters(graph: DependencyGraph, clusters: ReadonlySet<string>): DependencyGraph
export type VmMetric = 'vcpu' | 'vramGiB' | 'diskGiB'
export const LAYER_ORDER: readonly GraphNodeType[] // top -> bottom: vlan, portgroup, vm, datastore, storage, storageAdapter, host, switch, cluster
export const NODE_COLORS: Record<GraphNodeType, string> // hex, readable on light and dark backgrounds
export function nodeSize(node: GraphNode, metric: VmMetric, maxMetric: number): number // VM: 1 + 40 * value / max (max <= 0 -> 1); others: fixed per type
export function layerOffset(type: GraphNodeType, spacing: number): number // centred: (middleIndex - index) * spacing
export function escapeHtml(s: string): string // & < > " '
export type NodeShape = 'circle' | 'square' | 'hexagon' | 'cylinder' | 'diamond' | 'triangle' | 'bar' | 'triangleDown' | 'ring'
export const NODE_SHAPES: Record<GraphNodeType, NodeShape> // vm circle, host square, cluster hexagon, datastore cylinder, storage diamond, storageAdapter triangle, switch bar, portgroup triangleDown, vlan ring
```

`filterByClusters`: keep compute nodes whose `cluster` is in the set, then add every non-compute node in the **upstream** set of any kept node (only through non-compute nodes); keep links whose two ends are kept.

- [ ] **Step 1: Write the failing tests**:
  - `dependencies` on a host: upstream = {cluster, its switch, its vmk port group and that port group's VLAN, its HBA and LUN}; downstream = {its VMs}; **sibling host and the VMs' datastores are in neither set**.
  - `dependencies` on a datastore: upstream = {its LUN}; downstream = {VMs with a disk on it}.
  - `filterByClusters` keeps a datastore shared by two clusters when one is filtered out, but drops its link to the hidden VMs.
  - `filterByClusters` with an empty set returns an empty graph.
  - `nodeSize` scales the largest VM to 41 and returns 1 when `maxMetric` is 0.
  - `layerOffset('vm', 100)` is the opposite sign of `layerOffset('cluster', 100)`.
  - `NODE_SHAPES gives every node type a distinct shape` (9 types, 9 distinct values).
  - `escapeHtml('<img src=x onerror=alert(1)>')` → `'&lt;img src=x onerror=alert(1)&gt;'`; quotes and `&` escaped.
- [ ] **Step 2: Run** `npx vitest run src/engines/graph src/utils/escapeHtml.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** (breadth-first search over two adjacency maps built once per call).
- [ ] **Step 4: Run** — Expected: PASS; `npm run test:coverage` shows `src/engines/graph` ≥ 75 %.
- [ ] **Step 5: Commit** `feat(graph): dependencies, cluster filter, visual encoding`.

### Task 6: Dependencies and bundle wiring

**Files:**

- Modify: `package.json`, `package-lock.json`, `vite.config.ts`

- [ ] **Step 1: Install** `npm install react-force-graph-2d react-force-graph-3d`. Check with Context7 (`/vasturiano/react-force-graph`) that the installed versions accept React 19 as a peer, and note how `nodeLabel` renders (HTML string vs React element).
- [ ] **Step 2: Audit** `npm audit --audit-level=low` — Expected: exit 0. If it fails, stop and report to the user (ADR-0016), do not add overrides silently.
- [ ] **Step 3: Chunking**: add `three` as a direct dependency (same version the 3D lib resolves, needed for custom node shapes); in `manualChunks`, return `'vendor-three'` for `node_modules/three`; no other change (the force-graph modules land in the lazy chunks of Task 7).
- [ ] **Step 4: Build** `npm run build`, then `ls -l dist/assets | sort -k5 -n | tail -5`. If any JS chunk exceeds 2 MiB, set `workbox.maximumFileSizeToCacheInBytes` to the next MiB above the largest chunk, with a one-line comment citing ADR-0022 (keeps the graph offline).
- [ ] **Step 5: Commit** `build(deps): add react-force-graph 2d/3d (ADR-0022)`.

### Task 7: Graph view UI

**Files:**

- Create: `src/components/graph/GraphView.tsx`, `src/components/graph/Graph2D.tsx`, `src/components/graph/Graph3D.tsx`, `src/components/graph/GraphView.test.tsx`, `src/store/viewStore.ts`
- Modify: `src/components/layout/Header.tsx` (toggle button), `src/components/layout/Cockpit.tsx` (main pane switches on `view`), `src/store/datasetStore.ts` (`reset` also sets `view` back to `'dashboard'` via `useViewStore.getState()`), `src/i18n/locales/en/dashboard.json`, `src/i18n/locales/fr/dashboard.json`

**Interfaces:**

- Consumes: `buildGraph`, `dependencies`, `filterByClusters`, `NODE_COLORS`, `LAYER_ORDER`, `nodeSize`, `layerOffset`, `VmMetric`, `escapeHtml`; store `vinfo`, `vhost`, `topology`, `aggregates`.
- Produces: `useViewStore` with `view: 'dashboard' | 'graph'`, `setView(view)`. `Graph2D` and `Graph3D` share one props type: `{ data: DependencyGraph; width: number; height: number; dark: boolean; nodeColor: (n: GraphNode) => string; nodeVal: (n: GraphNode) => number; nodeLabel: (n: GraphNode) => string; onNodeClick: (n: GraphNode | null) => void }`; each is a default export loaded with `React.lazy`.

Behaviour: Header shows a "Graph" / "Dashboard" toggle (only with a dataset). `GraphView` = toolbar (2D/3D buttons, default 3D; VM size select vCPU/vRAM/storage, storage option disabled when every VM `diskGiB` is 0; "Layers" checkbox, default on; one checkbox per cluster, all on; legend from `NODE_COLORS`) + a line listing unavailable layers (node types absent from the graph) + canvas sized to the container (`ResizeObserver`) + detail panel when a node is selected (name, VM figures, counts per type upstream and downstream, rendered as JSX text). Graph data via `useMemo(buildGraph)`, then `filterByClusters`. With layers on, set `fz` (3D) or `fy` (2D) from `layerOffset` on each node before passing data; off, clear them. Selected node: full colour for it and its dependency sets, the rest `#94a3b8` at low opacity; click on background clears; selection clears when the node is filtered out. Powered-off VMs use a muted colour. Shapes from `NODE_SHAPES`: `Graph2D` draws them with `nodeCanvasObject` (and `nodePointerAreaPaint` with the same outline so clicks hit the shape); `Graph3D` returns a mesh from `nodeThreeObject` (`SphereGeometry`, `BoxGeometry`, `DodecahedronGeometry`, `CylinderGeometry`, `OctahedronGeometry`, `ConeGeometry`, flat `BoxGeometry`, `TetrahedronGeometry`, `TorusGeometry`), radius `Math.cbrt(nodeVal) * nodeRelSize` to match the library's sphere sizing; import `three` only inside `Graph3D.tsx`. Legend items show shape + colour (inline SVG). `nodeLabel` returns an escaped HTML string built with `escapeHtml` (or a React element if Task 6 step 1 found it supported — still no raw strings). Background follows `useTheme().resolved`.

i18n keys under `graph`: `toggle.graph`, `toggle.dashboard`, `renderer.2d`, `renderer.3d`, `metric.label`, `metric.vcpu`, `metric.vram`, `metric.storage`, `layers`, `clusters`, `unavailable` (with `{{layers}}`), `upstream`, `downstream`, `types.<GraphNodeType>` for all nine types, `empty` (no cluster selected).

- [ ] **Step 1: Write the failing tests** in `GraphView.test.tsx`, with `vi.mock('./Graph3D')` and `vi.mock('./Graph2D')` replaced by stubs that render one button per node calling `onNodeClick` and expose `nodeLabel` output in a `data-label` attribute:
  - `renders 3D by default and switches to 2D`.
  - `shows the unavailable-layers note when topology is empty`.
  - `clicking a host shows downstream VM count in the panel`.
  - `escapes a hostile VM name in the label and shows it as text in the panel` (`<img src=x onerror=alert(1)>` → `data-label` contains `&lt;img`, panel `textContent` contains the raw string, no `img` element in the document).
  - `unchecking every cluster shows the empty message`.
  - `Header toggle switches Cockpit to the graph view and reset returns to dashboard` (in `Header.test.tsx` or `Cockpit.test.tsx`, whichever exists).
- [ ] **Step 2: Run** `npx vitest run src/components/graph` — Expected: FAIL.
- [ ] **Step 3: Implement** the files above; FR + EN keys.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm run test:run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(dashboard): interactive dependency graph view (ADR-0022)`.

### Task 8: Final verification

- [ ] **Step 1:** `npm run typecheck && npm run lint && npm run test:run && npm run test:coverage && npm run build && npm audit --audit-level=low` — Expected: all pass.
- [ ] **Step 2:** `npm run dev`, load the two real exports from the user's OneDrive folder in the browser (local only), check: light + dark, FR + EN, 2D + 3D, layers on/off, cluster filter, click on a host, a datastore, the vSAN VLAN; load `public/samples/rvtools-sample.xlsx` and check the unavailable-layers note. If browser automation is unavailable, ask the user to run this check.
- [ ] **Step 3:** `npm run pptx -- public/samples/rvtools-sample.xlsx --out /tmp/x.pptx --quiet` still works (deck unchanged).
- [ ] **Step 4:** Commit any fix; push the branch only when the user asks.
