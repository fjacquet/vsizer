# ADR-0022 — Interactive dependency graph view (web only)

**Status**: Accepted
**Date**: 2026-12-18
**Builds on**: ADR-0001 (100 % client-side), ADR-0004 (memory-only state),
ADR-0006 (dashboard layout, amended here), ADR-0012 (asymmetric source),
ADR-0017 (multi-file import)

## Context

The dashboard answers "how loaded is each cluster". A colleague asked a different
question: how do the layers of a VMware estate depend on each other? Which VMs sit on
this host or this datastore, which network segment do they share, how heavy is one VM
compared with the others? The answer is a graph (cluster, host, VM, datastore, storage,
storage network, switch, port group, VLAN) that the user explores by clicking an object
and seeing what it needs and what needs it.

ADR-0006 deliberately forbade drill-down and filters on the dashboard. The graph is an
exploration tool, not a report: it lives in the web app only and never reaches the deck.

vsizer reads only `vInfo` and `vHost` today. Two real RVTools exports (2026-11-30, one
vCenter, two vSAN clusters, 940 VMs) confirmed the tabs and columns needed; a throwaway
spike built 1 154 nodes and 3 302 links from them.

Full design: `docs/superpowers/specs/2026-12-18-dependency-graph-design.md`.

## Decision

1. **One opt-in full-screen view.** A Graph / Dashboard toggle in the header swaps the
   main pane. The dashboard itself is unchanged; this amends ADR-0006 only by adding the
   view. Nothing changes in the PPTX deck or the CLI.
2. **2D and 3D renderers with a toggle** (`react-force-graph-2d`, `react-force-graph-3d`),
   each loaded lazily so the dashboard bundle does not grow. 3D is the default.
3. **Optional RVTools tabs**: `vDisk`, `vNetwork`, `vDatastore`, `dvPort`, `vPort`,
   `dvSwitch`, `vSwitch`, `vSC_VMK`, `vHBA`, `vMultiPath`. A missing tab removes its layer;
   ingest of `vInfo`/`vHost` is unchanged. Invalid topology rows are dropped without being
   counted in the parse-error badge.
4. **Edges point provider → consumer** (cluster → host → VM; storage → datastore → VM;
   storage → adapter → host; switch → host; switch → port group; VLAN → port group → VM;
   VMkernel port group → host). Selecting a node lights its **upstream** (what it needs)
   and **downstream** (what needs it), never upstream-then-downstream: selecting a host
   does not light its sibling hosts.
5. **Identity.** Hosts by name; VMs by host + name; infrastructure objects by vCenter
   (`VI SDK Server`) + name, not by file, so two exports of one vCenter share their
   datastores and distributed switches. One VLAN node per (switch, VLAN ID).
6. **Storage.** A vSAN datastore is provided by its cluster. LUN (`vMultiPath`) and
   FC/iSCSI adapter (`vHBA`) nodes appear only when present; local controllers are dropped.
   On vSAN the real storage network is the VMkernel port group (`vSC_VMK`).
7. **Visual encoding.** One colour and one shape per node type; VM size by vCPU, vRAM or
   provisioned storage; layers (one fixed coordinate per type) on by default; cluster
   filter separate from the export checkboxes. Factual wording only.
8. **Live Optics**: cluster, host and VM only; the view names the missing layers.

## Consequences

- Topology rows join `vinfo`/`vhost` in the memory-only store (ADR-0004) and are cleared
  by "Recommencer". Graph state (renderer, metric, filter, selection) is component state.
- Untrusted names reach a library that renders HTML labels: they are escaped.
- New dependencies (`react-force-graph-2d`, `react-force-graph-3d`, `three`) must pass the
  ADR-0016 audit gates. The graph chunk set (`vendor-three`, about 1.5 MB, plus
  Graph2D/Graph3D) loads lazily on the first opening of the graph view in either renderer;
  the dashboard path never loads it. It is precached for offline use (ADR-0018).
- Sized for estates under ~2 000 VMs; the cluster filter narrows larger ones.
- On clusters like the sample (vSAN, local boot devices only), storage and adapter layers
  are empty by nature, not broken.

## Alternatives

- **3D only.** The look the user liked, but harder to read labels and chains.
- **2D only (layered `dagMode`).** Lighter and screenshot-friendly, but not the look the
  user liked. Both kept behind a toggle instead.
- **Other graph libraries (Cytoscape.js, Sigma.js).** Not pursued: react-force-graph
  matched the reference the user chose and offers 2D and 3D with one API.
- **IP-subnet grouping.** Deferred: VM IPs depend on VMware Tools and RVTools gives no VM
  subnet mask; port group / VLAN is the reliable proxy.

## Related

ADR-0001, ADR-0004, ADR-0006, ADR-0012, ADR-0016, ADR-0017, ADR-0018.
