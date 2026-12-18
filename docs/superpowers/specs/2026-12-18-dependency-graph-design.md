# Dependency graph view — design

**Date**: 2026-12-18
**Status**: Approved 2026-12-18
**ADR to write first**: ADR-0022 (amends ADR-0006), per the doc-first workflow.

## Intent

A colleague's idea: show a VMware estate as an interactive graph linking its layers
(cluster, compute/host, VM, datastore, storage, storage network, Ethernet network,
port group, VLAN). The user clicks any object and sees everything it depends on and
everything that depends on it.

Why: free-form, interactive exploration of an estate in the **web app only**. Example
uses, not an exhaustive list:

- impact of losing a host or a datastore (which VMs sit on it, transitively what they touch);
- relative weight of a VM (node size by vCPU, vRAM or provisioned storage);
- which VMs share the same network segment.

Visual reference the user liked: react-force-graph `large-graph` example
(`ForceGraph3D`, `nodeAutoColorBy`, hover label, `linkDirectionalParticles={1}`).

## Goals

- New full-screen "Graph" view, reachable from the loaded dashboard.
- 2D and 3D renderings with a toggle (same data, same interactions).
- Node colour by object type, legend visible.
- VM node size selector: vCPU / vRAM / provisioned storage.
- Hover: name + key figures. Click: highlight dependency set, dim the rest.
- Cluster filter (multi-select) to narrow the graph.
- Works for typical estates: **< 2 000 VMs** (≈ 2 500 nodes once disks and NICs are
  edges, not nodes).

## Non-goals

- Nothing in the PPTX deck or the `vsizer-pptx` CLI.
- No IP-subnet inference in V1. "Same network" = same port group / VLAN. IP subnet is a
  possible later addition if the export carries IP + mask reliably.
- No editing, no saving of layouts, no export of the graph image (browser screenshot suffices).
- No performance tuning for estates far above 2 000 VMs beyond the cluster filter.

## Anti-goals (failure even if it "works")

- Workbook data leaving the browser (ADR-0001), or graph data persisted to
  `localStorage`/URL (ADR-0004). Selection/filter/toggles live in memory only.
- Main dashboard bundle getting heavier: graph libs must be lazy-loaded.
- Untrusted strings (VM names, port group names) rendered as raw HTML (XSS). Labels are
  rendered as JSX/text, never via HTML strings.
- Verdicts in the UI ("VMs lost", "at risk"). Stay factual like ADR-0003: "VMs hosted",
  "VMs with a disk on this datastore".
- An RVTools file missing the new tabs, or a Live Optics file, breaking ingest or the
  existing dashboard.

## Constraints

- React 19 + TS strict + Vite, Biome style, i18n FR + EN for every string, light + dark
  theme classes on all new components (`dark:` variants).
- CSP (`vite.config.ts`): `script-src 'self'`, `worker-src 'self' blob:`. Libraries must
  be bundled (no CDN), must not need `eval`.
- PWA precache (`vite.config.ts` → `globPatterns`): Workbox's default per-file limit
  (2 MiB) may skip a large three.js chunk. Either raise
  `maximumFileSizeToCacheInBytes` or accept that the graph view needs network on first use
  — builder checks the chunk size and picks; prefer keeping it offline-capable.
- Supply-chain policy ADR-0015/0016: new deps must pass the strict audit gates.
- Coverage gate (ADR-0005): graph-building and traversal logic goes in `src/engines/graph/`
  and must meet 75 %. The React view is thin.

## Approaches considered

|       | Approach                                           | Trade-off                                                           |
| ----- | -------------------------------------------------- | ------------------------------------------------------------------- |
| A     | 3D only (`react-force-graph-3d`), lazy chunk       | The look the user liked; harder to read labels/chains; one dep      |
| B     | 2D only (`react-force-graph-2d`, `dagMode` layers) | Lighter, readable, screenshot-friendly; not the look the user liked |
| **C** | **2D + 3D with a toggle**                          | **Best of both; two deps, two renderers to keep working**           |

**Picked: C** (user's choice). Both libraries share the same props API, so one data model
and one interaction layer feed both. Each renderer is its own lazy chunk; the 3D chunk
(three.js) loads only when the user switches to 3D. Default renderer: **3D** (the reference
the user liked); the toggle remembers the choice in memory for the session only.

## Design decisions

### Placement

- A "Graph" / "Dashboard" toggle button in the `Header`, next to Export PPTX, visible only
  in the loaded state. It switches the main pane between the existing Cockpit content and
  the graph view. The sidebar stays (upload/sources); the graph takes the full main pane
  height (viewport minus header).
- ADR-0022 records this as an amendment to ADR-0006 (which forbade drill-down/filters).
  The dashboard itself is unchanged.

### Data sources

V1 needs RVTools tabs that vsizer does not read today (only `vInfo`, `vHost` now). New
tabs are **optional**: missing tab ⇒ those node types and edges are simply absent, with a
small note in the graph view listing which layers are unavailable.

Column names below were **verified on two real RVTools exports** (2026-11-30, one vCenter,
two vSAN clusters, 940 VMs). A throwaway spike built the graph from them: 1 154 nodes,
3 302 links.

| Layer (user's word) | Node type                          | RVTools source (verified columns)                                                                                                                                                                                                     |
| ------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cluster             | `cluster`                          | `vInfo.Cluster` / `vHost.Cluster` (exists)                                                                                                                                                                                            |
| compute             | `host`                             | `vHost.Host` (exists)                                                                                                                                                                                                                 |
| vm                  | `vm`                               | `vInfo.VM`, `CPUs`, `Memory` (MiB), `Provisioned MiB`, `Powerstate`, `Template`                                                                                                                                                       |
| datastore           | `datastore`                        | `vDatastore.Name`, `Type` (`VMFS`/`vsan`/…), `Cluster name`, `Hosts`; VM→datastore via `vDisk.Path` = `[ds] folder/file.vmdk`                                                                                                         |
| storage             | `storage`                          | **Only for non-vSAN block datastores**: one node per LUN from `vMultiPath` (`Datastore`, `Disk`, `Vendor`, `Model`). For vSAN the datastore is provided by its cluster (`vDatastore.Cluster name`), no storage node.                  |
| storage network     | `storageAdapter` + vmk port groups | `vHBA` rows of type FC / iSCSI only (local controllers such as `Block SCSI` are dropped); **plus VMkernel port groups** from `vSC_VMK` (`Host`, `Port Group`, `IP Address`, `Subnet mask`) — on vSAN this is the real storage network |
| Ethernet network    | `switch`                           | `dvSwitch.Switch` + `Host members` (comma list); `vSwitch.Host` + `Switch` (standard switch, one node per host+switch)                                                                                                                |
| port group          | `portgroup`                        | `dvPort.Port` + `Switch`; `vPort.Port Group` + `Switch` + `Host`                                                                                                                                                                      |
| vlan                | `vlan`                             | `dvPort.VLAN` / `vPort.VLAN`; **one node per (switch, VLAN ID)** _(builder's call)_                                                                                                                                                   |
| VM ↔ port group     | edge                               | `vNetwork.VM`, `Network` (port group name), `Switch`                                                                                                                                                                                  |

Spike findings that shape the design:

- On these (VxRail-style) clusters every VM sits on its cluster's vSAN datastore;
  `vMultiPath` only lists Dell BOSS boot devices and `vHBA` only local controllers. Storage
  and storageAdapter nodes are therefore often empty: the view must not look broken without
  them.
- `vDatastore` lists **every datastore of the vCenter** (245), not just the exported
  clusters'. Keep only datastores referenced by a kept VM's `vDisk` path or whose
  `Cluster name` / `Hosts` touch a kept host.
- Templates stay in, as on the dashboard (same `vinfo` rows).

VMs: exactly the `vInfo` rows the dashboard already uses (no extra filter), powered-off
VMs drawn with reduced opacity _(builder's call: graph counts match the dashboard)_.

Edges (undirected for drawing, but carry a **direction "provider → consumer"** for
traversal; the chain always ends at VMs):

- cluster → host → vm
- cluster → datastore (vSAN only)
- storage → datastore → vm (one edge per VM/datastore pair, disk count + capacity as edge data)
- storage → storageAdapter → host (FC/iSCSI, when the adapter resolves to that storage)
- switch → host, switch → portgroup, vlan → portgroup → vm (one edge per VM/port group pair)
- portgroup → host for VMkernel port groups (vSAN, vMotion, management): selecting the vSAN
  VLAN shows every host and, through them, every VM that depends on it

Tests use synthetic workbooks built with `buildXlsxBuffer` and the verified RVTools
headers; no real export is committed.
Parsing follows the existing pattern: `findSheet` + `mapColumns` in
`engines/parser/adapters/rvtools.ts`, Zod schemas in `schemas.ts`.

**Live Optics**: graph built from what its workbook provides (at minimum cluster, host,
VM). Other layers shown as unavailable. ADR-0022 documents the asymmetry, like ADR-0012.

**Object identity / multi-file import (ADR-0017)**: infrastructure objects (datastore, port
group, switch, VLAN, storage) are keyed by **vCenter** (`VI SDK Server` column, seen on
vInfo, vHost and the infra tabs; builder confirms on vDisk/vNetwork) plus name, not by source file. Two exports of the same vCenter therefore
share their datastores and distributed switches — which the spike confirmed is the real
case. Clusters keep the existing collision-resolved names.

### Memory

New rows (datastores, disks, NICs, ports…) are held in the Zustand store like
`vinfo`/`vhost`: memory-only, cleared by "Recommencer". The graph itself is derived
(`useMemo`) from store rows, never stored.

### Dependency semantics (click)

Selecting node X highlights:

- **upstream**: everything reachable from X following edges _against_ the provider→consumer
  direction (what X needs), and
- **downstream**: everything reachable _along_ it (what needs X).

Never upstream-then-downstream: selecting a host must not light up its sibling hosts via
the cluster. With the edge directions above: host ⇒ upstream {cluster, its switches, its
adapters, their storage}; downstream {its VMs}. The VMs' datastores and port groups are the
VMs' own upstream, not dependents of the host, so they stay dimmed. Datastore ⇒ upstream
{its storage}; downstream {VMs with a disk on it}. Strict two-direction reachability only;
`dependencies.ts` tests cover these two examples.

Selected set: full opacity; others dimmed; side panel lists selected node facts and the
counts per type in each direction (e.g. "Downstream: 42 VM"). Click empty space clears.

### Visual encoding

- Colour per node type, fixed palette from existing theme tokens (not `nodeAutoColorBy`, so
  colours are stable across files and match the legend).
- VM size: `nodeVal` = selected metric (vCPU, vRAM GiB, provisioned storage GiB), scaled
  so the largest VM is a sensible max size. Non-VM nodes have a fixed size per type.
- **Layers ("strates"), on by default**: one fixed coordinate per node type — Z in 3D
  (stacked planes), Y in 2D (rows); nodes move freely inside their layer. A toolbar checkbox
  turns them off (free force layout). Order top → bottom: VLAN, port group, VM, datastore,
  host, switch, cluster (shortest VM edges; validated in the spike). User asked for it to
  simplify navigation.
- **Shape per node type** (user request), on top of colour, so types stay readable when
  dimmed and for colour-blind users. 2D (canvas) / 3D (three.js geometry):
  VM circle / sphere · host square / cube · cluster hexagon / dodecahedron ·
  datastore cylinder / cylinder · storage (LUN) diamond / octahedron · storage adapter
  triangle / cone · switch wide bar / flat box · port group small down-triangle /
  tetrahedron · VLAN ring / torus. The legend shows shape + colour.
- Hover label rendered as JSX (React escapes text).
- Canvas background follows light/dark theme.
- Toolbar above the canvas: 2D/3D toggle, VM-size selector, cluster filter (multi-select,
  default all), legend. The cluster filter is **separate** from the export checkboxes in the
  sidebar.

### Cluster filter

Filtered graph = the selected clusters' hosts and VMs, plus every non-compute node (datastore,
port group, switch, VLAN, storage, adapter) connected to them. Shared objects stay visible
even if also used by filtered-out clusters; their edges to hidden nodes are dropped.

## Module layout (proposed)

- `src/engines/parser/adapters/rvtools.ts` + schemas — new optional sheet adapters.
- `src/engines/graph/buildGraph.ts` — rows → `{ nodes, links }` (pure, tested).
- `src/engines/graph/dependencies.ts` — upstream/downstream reachability (pure, tested).
- `src/engines/graph/filter.ts` — cluster filter (pure, tested).
- `src/components/graph/GraphView.tsx` — toolbar + lazy renderer + detail panel.
- `src/components/graph/Graph2D.tsx`, `Graph3D.tsx` — thin wrappers, each `React.lazy`.
- i18n keys in `dashboard` namespace, FR + EN.

## Testing

- Engines: unit tests for each adapter (fixture from the real export), `buildGraph`,
  `dependencies` (including the "no sibling host" case), `filter`.
- Ingest: workbook without the new tabs still parses identically (regression).
- Components: smoke tests with the force-graph modules mocked (jsdom has no WebGL/canvas).
- Manual: open the view on the real export in light + dark, FR + EN, 2D + 3D, offline (PWA).

## Left to the builder

- Exact RVTools column names and the precise storage / storage-network resolution, once the
  real export is available.
- Scaling formula for VM node size, link styling, particles on/off.
- Detail panel layout and wording (factual).
- Whether to raise the Workbox per-file cache limit (preferred) after measuring the chunk.
- Force-engine tuning (`cooldownTicks`, `warmupTicks`) for ~2 500 nodes.
