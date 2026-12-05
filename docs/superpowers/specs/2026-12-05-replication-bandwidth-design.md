# Replication bandwidth estimate (Live Optics) — design

**Date**: 2026-12-05
**Status**: Approved (2026-12-05)
**Builds on**: ADR-0001 (client-side), ADR-0003 (factual-only), ADR-0007 (stretched), ADR-0010 (Live Optics formats)

## Intent

Pre-sales need to size the inter-site link for a VxRail → PowerStore move where the
estate stays stretched (PowerStore Metro Volume, synchronous). Metro replicates every
write, so the link must carry the write throughput at its maximum, or write latency
rises on congestion. vsizer already ingests the Live Optics VMWARE workbook; its
`Summary` sheet carries cluster-level I/O figures. Add one factual block to the overview (all clusters) slide.

## Goals

- A "Replication bandwidth estimate" block on the existing overview slide (no separate
  slide; user decision 2026-12-05), shown only when the data exists, one line per Live
  Optics file.
- Primary figure: **peak** = `IOPS Peak × Avg Write IO Size`, assuming 100 % writes
  (no read/write ratio needed) and the average write size applied at peak. Secondary: same with `IOPS 95th Percentile`.
  Context line: average daily write volume, also in Gb/s and GB/s.
- Every figure shown in **both Gb/s and GB/s** (decimal: 1 GB = 10^9 B, 1 Gb = 10^9 bit).
- Assumptions printed on the slide: collection window (Start/End from `Summary`),
  100 % write assumption, Metro Volume RTT ≤ 5 ms (**to confirm for PowerStoreOS 5.2**).

## Non-goals / anti-goals

- No recommendation on link size, no verdict (ADR-0003).
- No per-cluster figures: `Summary` is estate-wide and per-VM/per-host peaks are not additive.
- No dashboard card, no user-tunable factors (YAGNI; revisit on request).
- No RVTools support (no I/O data). No asynchronous-replication model.
- Never present the number as exact or as an "upper bound": the peak IO size may exceed the
  window average (host peak throughput ÷ peak IOPS ≈ 43 KiB vs 27.48 KiB on the sample), so the
  figure may under-estimate. User chose to show one figure with its two assumptions stated.

## Constraints

- 100 % client-side, memory-only; nothing persisted (ADR-0001/0004).
- Logic in `src/engines/` with tests (75 % gate); i18n keys in FR and EN (`pptx` namespace).
- The client sample workbook is customer data: never committed. Tests use a synthetic fixture.
- Doc-first: ADR-0021 + `docs/adr/README.md` + CHANGELOG `[Unreleased]` + PRD §5 before code.

## Approaches considered

- **A (chosen)**: estate-wide block on the overview slide, fed by the `Summary` sheet
  (first built as a separate slide, then moved by user decision).
- B: per-cluster split from `VM Performance` — rejected, peaks are not additive.
- C: separate script outside the export — rejected, not the "export complement" asked for.

## Design

1. **Parser**: the Live Optics adapter reads the `Summary` sheet (label/value rows) into an
   optional `ReplicationInputs` `{ peakIops, p95Iops, avgWriteIoKiB, dailyWriteMiB, start, end }`,
   validated with Zod. Missing sheet or any missing field → `undefined` (no block, no error).
2. **Engine** (`engines/aggregation/replication.ts`, pure): returns bytes/s for peak, P95 and
   average, plus Gb/s and GB/s conversions. KiB→bytes ×1024; MiB→bytes ×1048576.
3. **Ingest**: `IngestResult` gains optional `replication` per source file. Several files →
   one row per file, no total.
4. **Export**: `assembleBuildPptxInput` passes it through; `buildPptx` hands it to the overview
   slide, which draws the block only when present. The CLI gets it for free (same functions).

Check value on the sample (not committed): peak ≈ 18.2 Gb/s ≈ 2.28 GB/s; P95 ≈ 6.2 Gb/s;
average daily write ≈ 227 MiB/s.

## Known limits (stated on the slide or in the ADR)

- One-day collection window (2026-12-03 → 12-04): may not capture month-end peaks.
- Live Optics does not document "IOPS Peak"; assumed to be a peak of the cluster total.
- Unknown whether Live Optics counts vSAN-internal traffic; a vSAN performance graph
  (cluster VM write throughput) from the customer is the reliable cross-check.

## Left to the builder

Slide layout inside the Midnight Executive palette, exact FR/EN wording, Zod schema
details, handling of a `Summary` whose labels are localized or reordered.
