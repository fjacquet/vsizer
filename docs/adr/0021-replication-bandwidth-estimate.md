# ADR-0021 — Replication bandwidth estimate from the Live Optics `Summary` sheet

**Status**: Accepted
**Date**: 2026-12-05
**Builds on**: ADR-0001 (100 % client-side), ADR-0003 (factual-only PPTX),
ADR-0007 (stretched clusters), ADR-0010 (extended import formats)

## Context

A common pre-sales scenario is a VxRail (stretched vSAN) estate moving to two
PowerStore arrays, still stretched, using **Metro Volume** (synchronous,
active/active). Metro Volume acknowledges a host write only after both mirrors
committed it, so the inter-site link must carry the write throughput at its
maximum: a saturated link raises write latency for every VM.

The Live Optics VMWARE workbook already ingested by vsizer carries a `Summary`
sheet with **cluster-level** I/O figures for the collection window: `IOPS Peak`,
`IOPS 95th Percentile`, `Avg Write IO Size (KiB)`, `Avg Daily Write (MiB)`,
`Start Time`, `End Time`. Per-VM and per-host peaks (`VM Performance`,
`ESX Performance`) are **not** additive: their sum (≈ 148 Gb/s on the sample)
is meaningless because the peaks never coincide.

## Decision

1. **Parse `Summary`** (Live Optics only) into an optional `ReplicationInputs`
   (`peakIops`, `p95Iops`, `avgWriteIoKiB`, `dailyWriteMiB`, `start`, `end`),
   validated with Zod. A missing sheet or any missing/non-positive numeric field
   yields `undefined`: no block, no error.
2. **Formula.** `bytes/s = IOPS × Avg Write IO Size (KiB) × 1024`, for the peak
   and the 95th percentile; the daily average is
   `Avg Daily Write (MiB) × 1 048 576 / 86 400`. The figure assumes **100 %
   writes** (no read/write split applied) and the **average write size applied at
   peak**.
3. **Units.** Every figure is shown in both **Gb/s and GB/s**, decimal
   (1 GB = 10⁹ B, 1 Gb = 10⁹ bit).
4. **A block on the existing overview ("all clusters") slide**, below the
   cluster rows, not a separate slide (user decision 2026-12-05). Each Live
   Optics file gets one line: file name, collection window, peak, 95th
   percentile and daily average. The block also carries the two assumptions and
   a reminder that Metro Volume needs a round-trip latency ≤ 5 ms (to confirm
   for PowerStoreOS 5.2). The cluster rows shrink to make room. No verdict and
   no link-size recommendation (ADR-0003).
5. **Multi-file (ADR-0017):** one line per Live Optics file (user decision:
   "one value per file"), **no total** (peaks are not additive), at most 4
   lines. RVTools files contribute nothing.

## Consequences

- RVTools and classic Live Optics exports produce an unchanged deck.
- The figure is an estimate, **not** an upper bound. Known limits:
  - **One-day window.** The sample covers 2026-12-03 → 12-04; a single day may
    miss month-end or batch peaks.
  - **"IOPS Peak" is undocumented** by Dell; it is assumed to be a peak of the
    cluster total.
  - **vSAN-internal traffic.** It is unknown whether Live Optics counts it.
    Supporting evidence, not proof: on the sample, `Summary` Avg Daily Write
    (≈ 227 MiB/s) matches VM-level average write IOPS × write IO size to within
    ≈ 4 %, whereas a Summary that included the vSAN mirror would be roughly
    double. A vSAN performance graph (cluster VM write throughput) from the
    customer is the reliable cross-check.
  - **Peak I/O size.** Host peak throughput ÷ host peak IOPS is ≈ 43 KiB on the
    sample versus 27.48 KiB on average, so the figure may **under-estimate** if
    peak I/Os are larger. That ratio mixes reads and writes and combines
    non-simultaneous peaks, so it is a hint, not a correction; the user chose to
    show one figure with its assumptions stated.
- The `Summary` layout (label/value rows, first row read as headers by
  `parseXlsx`) is an undocumented Dell format; a future build may rename labels.

## Alternatives

- **Per-cluster split from `VM Performance`.** Rejected: only averages split
  cleanly; the requirement is about the maximum.
- **A second, more conservative figure** (peak × peak-period IO size from
  `ESX Performance`). Rejected for now: adds an input and a second assumption.
  Revisit if the under-estimate matters in practice.
- **A separate slide at the end of the deck.** Implemented first, then replaced:
  the figures belong with the all-clusters view rather than on a page of their
  own.
- **Standalone script outside the export.** Rejected: not the export complement
  that was asked for.

## Related

ADR-0001, ADR-0003, ADR-0007, ADR-0010, ADR-0017.
