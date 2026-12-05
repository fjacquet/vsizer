# Replication bandwidth estimate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add one factual PPTX slide estimating inter-site replication bandwidth (Gb/s and GB/s) from the Live Optics VMWARE workbook `Summary` sheet.

**Architecture:** The Live Optics path reads `Summary` into an optional `ReplicationInputs`, carried through `ParsedDataset → IngestResult → datasetStore → assembleBuildPptxInput → buildPptx`. A pure engine function converts it to bandwidth; a new slide renders one row per Live Optics file. The CLI gets it for free (same functions).

**Tech Stack:** TypeScript strict, Zod 4, SheetJS (via `parseXlsx`), pptxgenjs, Vitest, Biome, react-i18next.

**Spec:** `docs/superpowers/specs/2026-12-05-replication-bandwidth-design.md`

## Global Constraints

- 100 % client-side, memory-only; no fetch, no `localStorage`/URL persistence (ADR-0001/0004).
- Factual only (ADR-0003): no verdict, no link-size recommendation.
- Units shown in **both** Gb/s and GB/s, decimal (1 GB = 10^9 B, 1 Gb = 10^9 bit). KiB = 1024 B, MiB = 1 048 576 B.
- Peak figure = `IOPS Peak × Avg Write IO Size (KiB)`, assuming 100 % writes; secondary = same with `IOPS 95th Percentile`; context = `Avg Daily Write (MiB) / 86400`.
- Slide text: "Metro Volume : RTT ≤ 5 ms" marked "à confirmer pour PowerStoreOS 5.2" / "to confirm for PowerStoreOS 5.2".
- Never call the figure an "upper bound" / "borne haute" (user decision 2026-12-05, option a): the slide states its two assumptions (100 % writes; average write IO size applied at peak, may under-estimate). On the sample, host peak throughput ÷ host peak IOPS ≈ 43 KiB vs 27.48 KiB average: record this in the ADR as a known limit.
- Shown only for Live Optics sources whose `Summary` yields all required fields; otherwise no slide, no error.
- Multi-file: one row per Live Optics file, **no total** (peaks are not additive).
- i18n: every string in both `src/i18n/locales/en/pptx.json` and `fr/pptx.json`.
- Biome style: single quotes, no semicolons, 100 cols; `import type`; no non-null assertions.
- Tests use **synthetic** numbers only. The client workbook (`<client export zip>`) is never committed or copied into the repo.
- Do not commit or push unless the user asks. If they do, write the message to a file and use `git commit -F <file>`; end it with the attribution lines from the session reminder.

## Review Focus

- `Summary` sheet absent, or labels differently cased/ordered → `undefined`, nothing thrown.
- A required cell blank, `0`, negative or text (`"N/A"`) → `undefined`; no `NaN`/`Infinity` ever reaches a slide.
- First `Summary` row sits in `ParsedSheet.headers` (parseXlsx treats row 1 as headers); a label placed on row 1 must still be read.
- RVTools and classic Live Optics → deck slide count unchanged.
- Two Live Optics files → two rows; one Live Optics + one RVTools → one row; `start`/`end` absent → window line omitted.

---

### Task -1: Branch

- [ ] **Step 1:** The repo is on `main` and CI deploys on every push to `main`. Before any edit: `git switch -c feat/replication-bandwidth`. All work, and any commit the user asks for, stays on this branch.

### Task 0: Documentation first (project rule)

**Files:**

- Create: `docs/adr/0021-replication-bandwidth-estimate.md`
- Modify: `docs/adr/README.md` (append index row), `CHANGELOG.md` (`[Unreleased]` → `### Added`), `docs/PRD.md` (§5.4 bullet), `docs/superpowers/specs/2026-12-05-replication-bandwidth-design.md` (see step 3)

- [ ] **Step 1: Write ADR-0021** in Nygard format matching ADR-0010/0012 (Status Accepted, Date 2026-12-05, Builds on 0001/0003/0007/0010; Context, Decision (numbered 1–5 = parse `Summary`, formula, units, slide rules, multi-file), Consequences, Alternatives (B per-cluster, C script), Related). Put the three known limits from the spec in Consequences verbatim, plus this evidence for the vSAN double-count limit: on the sample, `Summary` Avg Daily Write (≈ 227 MiB/s) matches VM-level average write IOPS × write IO size to within ≈ 4 %, whereas a Summary that included the vSAN mirror would be roughly double (supporting evidence, not proof).
- [ ] **Step 2: Append** row `| 0021 | Replication bandwidth estimate from Live Optics Summary | Accepted (builds on 0003 / 0010) |` to `docs/adr/README.md`; add a CHANGELOG `### Added` entry; add one PRD §5.4 bullet describing the conditional slide.
- [ ] **Step 3: Spec consistency edit:** in the spec's Goals, replace "average daily write volume as MiB/s" with "average daily write volume, also in Gb/s and GB/s" (every figure shows both units). Mark the spec Status "Approved".
- [ ] **Step 4: Verify:** `rtk grep -n "0021" docs/adr/README.md` shows the row; `npx biome check docs 2>&1 | tail -3` unaffected (docs are not linted; just confirm no error).

### Task 1: Types and `Summary` reader

**Files:**

- Create: `src/types/replication.ts`, `src/engines/parser/adapters/liveopticsSummary.ts`, `src/engines/parser/adapters/liveopticsSummary.test.ts`
- Modify: `src/types/index.ts` (re-export), `src/engines/parser/schemas.ts` (add `ReplicationInputsSchema`), `src/engines/parser/normalizeColumns.ts`

**Interfaces:**

- Produces (`src/types/replication.ts`, re-exported from `@types`):
  `interface ReplicationInputs { peakIops: number; p95Iops: number; avgWriteIoKiB: number; dailyWriteMiB: number; start: string | null; end: string | null }`
  `interface SourceReplication { file: string; inputs: ReplicationInputs }`
- Produces: `readReplicationInputs(workbook: ParsedWorkbook): ReplicationInputs | undefined`
- Produces: `ParsedDataset.replication?: ReplicationInputs` (set only when `source === 'liveoptics'`).

- [ ] **Step 1: Write failing tests** in `liveopticsSummary.test.ts`, building workbooks with `buildXlsxBuffer` + `parseXlsx`. Fixture `Summary` rows (label, value), first row **is** `['IOPS Peak', 100000]` to cover the headers quirk; then `['IOPS 95th Percentile', 25000]`, `['Avg Write IO Size (KiB)', 32]`, `['Avg Daily Write (MiB)', 86400]`, `['Start Time', '2026-12-03T17:01:00.000+01:00']`, `['End Time', '2026-12-04T17:01:00.000+01:00']`. Tests (names):
  - `reads all fields, including the pair on the first row` → `toEqual({ peakIops: 100000, p95Iops: 25000, avgWriteIoKiB: 32, dailyWriteMiB: 86400, start: '2026-12-03T17:01:00.000+01:00', end: '2026-12-04T17:01:00.000+01:00' })`
  - `matches labels case-insensitively and in any order`
  - `returns undefined when the Summary sheet is absent`
  - `returns undefined when a required value is blank, zero, negative or text` (`it.each` over `null`, `0`, `-5`, `'N/A'` for `IOPS Peak`)
  - `start and end are null when absent` (other fields still returned)
  - in `normalizeColumns.test.ts`: `normalizeWorkbook` returns `replication` for a Live Optics workbook with Summary and `undefined` for an RVTools workbook.
- [ ] **Step 2: Run** `npx vitest run src/engines/parser/adapters/liveopticsSummary.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `readReplicationInputs`: `findSheet(workbook, ['summary'])`; rebuild label/value pairs as `[headers[0], headers[1]]` followed by `[row[headers[0]], row[headers[1]]]` per row; normalize labels with `trim().toLowerCase()`; map the six labels `iops peak`, `iops 95th percentile`, `avg write io size (kib)`, `avg daily write (mib)`, `start time`, `end time`; coerce with `readNumber`/`readString` from `columnMap`; validate with `ReplicationInputsSchema` (`z.number().positive().finite()` ×4, `z.string().nullable()` ×2) using `safeParse`, returning `undefined` on failure.
- [ ] **Step 4: Wire** `normalizeWorkbook`: add `replication?: ReplicationInputs` to `ParsedDataset` and set it from `readReplicationInputs(workbook)` only in the `liveoptics` branch.
- [ ] **Step 5: Run** the two test files + `npm run typecheck` → PASS.
- [ ] **Step 6:** Commit only if the user asked (`feat(parser): read Live Optics Summary replication inputs`).

### Task 2: Bandwidth engine

**Files:**

- Create: `src/engines/aggregation/replication.ts`, `src/engines/aggregation/replication.test.ts`

**Interfaces:**

- Consumes: `ReplicationInputs` (Task 1).
- Produces: `interface Bandwidth { gbps: number; gBps: number }`, `interface ReplicationEstimate { peak: Bandwidth; p95: Bandwidth; average: Bandwidth }`, `estimateReplicationBandwidth(inputs: ReplicationInputs): ReplicationEstimate`.

- [ ] **Step 1: Failing test** with `{ peakIops: 100000, p95Iops: 25000, avgWriteIoKiB: 32, dailyWriteMiB: 86400, start: null, end: null }`: `peak.gBps` ≈ 3.2768, `peak.gbps` ≈ 26.2144, `p95.gBps` ≈ 0.8192, `p95.gbps` ≈ 6.5536, `average.gBps` ≈ 0.001048576, `average.gbps` ≈ 0.008388608 (`toBeCloseTo(x, 6)`). Second test: `gbps === gBps * 8` for all three.
- [ ] **Step 2:** Run `npx vitest run src/engines/aggregation/replication.test.ts` → FAIL.
- [ ] **Step 3: Implement.** bytes/s = `iops × avgWriteIoKiB × 1024`; average bytes/s = `dailyWriteMiB × 1048576 / 86400`; `gBps = bytes/1e9`, `gbps = gBps × 8`. Pure, no I/O.
- [ ] **Step 4:** Run → PASS; check coverage gate stays ≥ 75 % with `npm run test:run`.

### Task 3: Carry the data to the export

**Files:**

- Modify: `src/engines/ingest.ts`, `src/store/datasetStore.ts`, `src/hooks/useDatasetUpload.ts`, `src/hooks/useExport.ts`, `src/engines/export/pptx/assemble.ts`, `src/engines/export/pptx/builder.ts` (type only here)
- Test: `src/engines/ingest.test.ts`, `src/engines/export/pptx/assemble.test.ts`, `src/test/fixtures/buildXlsx.ts` (add helper)

**Interfaces:**

- Consumes: `ParsedDataset.replication`, `SourceReplication`.
- Produces: `IngestResult.replication: SourceReplication[]`; `DatasetState.replication: SourceReplication[]` and `setMergedDataset({ ..., replication })`; `BuildPptxInput.replication?: ReadonlyArray<SourceReplication>`; `assembleBuildPptxInput(dataset: Pick<IngestResult,'globals'|'aggregates'|'vhost'|'vinfo'> & { replication?: ReadonlyArray<SourceReplication> }, strings, selectedClusters)` forwards it (default `[]`).
- Produces (fixture): `buildLiveOpticsXlsx(summaryRows?: ReadonlyArray<ReadonlyArray<unknown>>): ArrayBuffer` — a minimal modern Live Optics workbook (`VMs`, `ESX Hosts`, optional `Summary`) that ingests to ≥ 1 cluster. Copy the sheet/column shape from the modern fixture in `src/engines/parser/adapters/liveoptics.test.ts`.

- [ ] **Step 1: Failing tests:** (a) `ingestDataset` on `buildLiveOpticsXlsx(summary)` → `replication` has one entry `{ file: 'lo.xlsx', inputs: { peakIops: 100000, … } }`; (b) on `buildRvToolsXlsx()` → `[]`; (c) two Live Optics files + one RVTools → two entries, file names preserved; (d) `assembleBuildPptxInput` returns `input.replication` equal to the dataset's (same reference), and `[]` when omitted.
- [ ] **Step 2:** Run the two test files → FAIL.
- [ ] **Step 3: Implement** the pass-through at each hop: `parsed.replication` → `ingest.ts` pushes `{ file: file.name, inputs }`; store field + `emptyState()` `[]` + `setMergedDataset` param; `useDatasetUpload` passes `replication: result.replication`; `useExport` reads `replication` from the store and passes it to `assembleBuildPptxInput`; `BuildPptxInput` gains the optional field.
- [ ] **Step 4:** Run tests + `npm run typecheck` → PASS (existing store/hook tests that call `setMergedDataset` must still compile: if any construct the input literal, add `replication: []`).

### Task 4: Slide, strings, i18n, builder

**Files:**

- Create: `src/engines/export/pptx/slides/replicationSlide.ts`
- Modify: `src/engines/export/pptx/format.ts` (+ test), `src/engines/export/pptx/slides/contentionAnnex.ts` (export `drawHeaderRail`, no other change), `src/engines/export/pptx/builder.ts`, `src/engines/export/pptx/strings.ts`, `src/i18n/locales/en/pptx.json`, `src/i18n/locales/fr/pptx.json`
- Test: `src/engines/export/pptx/builder.test.ts`, `format.test.ts`, `strings.test.ts`

**Interfaces:**

- Consumes: `estimateReplicationBandwidth`, `Bandwidth`, `ReplicationEstimate`, `SourceReplication`.
- Produces: `fmtGbps(n: number): string` (1 decimal) and `fmtGBps(n: number): string` (2 decimals) in `format.ts`, using the same decimal-separator convention as `fmtGhzPptx`.
- Produces: `interface ReplicationRow { file: string; estimate: ReplicationEstimate; start: string | null; end: string | null }`; `interface ReplicationSlideStrings { title: string; subtitle: string; columns: { source: string; peak: string; p95: string; average: string }; window: (v: { start: string; end: string }) => string; assumptionAllWrites: string; rttNote: string; footer: string }`; `addReplicationSlide(pptx: PptxGenJS, rows: ReadonlyArray<ReplicationRow>, strings: ReplicationSlideStrings): void` — returns early on empty `rows`.
- Produces: `PptxStrings.replication: ReplicationSlideStrings`; i18n keys under `replication.*` (`title`, `subtitle`, `columns.{source,peak,p95,average}`, `window`, `assumptionAllWrites`, `rttNote`, `footer`).

- [ ] **Step 1: Failing tests:** `format.test.ts` — `fmtGbps(26.2144)` and `fmtGBps(3.2768)` per the existing decimal convention (copy the assertion style of the `fmtGhzPptx` test); `strings.test.ts` — `buildPptxStrings(createPptxT('fr'|'en'), …).replication.title` is non-empty and differs between FR and EN, and `rttNote` contains `5 ms` and `5.2`; `builder.test.ts` — `buildPptx` with `replication: [{ file: 'lo.xlsx', inputs }]` yields exactly one more `ppt/slides/slideN.xml` entry than with `replication: []` (count with `unzipSync` from `fflate`, regex `/^ppt\/slides\/slide\d+\.xml$/`); empty/absent → count unchanged.
- [ ] **Step 2:** Run those tests → FAIL.
- [ ] **Step 3: Implement** the slide following `contentionAnnex.ts`: white page, `drawHeaderRail` (now imported), title/subtitle on the navy band, a header line of gold eyebrow column labels, one row per file (`file` left; peak, p95, average columns each two lines: `"{Gb/s} Gb/s"` bold then `"{GB/s} GB/s"` grey), then three note lines at the bottom (window — omitted when `start`/`end` is null —, `assumptionAllWrites`, `rttNote`), footer at y = 7.1. No colored verdicts (ADR-0003). Cap displayed rows at 6; extra rows are not drawn (state in a code comment: `shortcut: 6-file cap, add pagination if a real estate needs more`).
- [ ] **Step 4: Builder:** after the cluster loop, `const rows = (input.replication ?? []).map(({ file, inputs }) => ({ file, estimate: estimateReplicationBandwidth(inputs), start: inputs.start, end: inputs.end }))` then `addReplicationSlide(pptx, rows, input.strings.replication)`. Update the slide-order doc comment (replication slide last). `strings.ts`: add `replication` block (`footer` takes `{ file: sourceFile }`).
- [ ] **Step 5: Copy** — EN: title "Replication bandwidth estimate"; subtitle "Source: Live Optics Summary · I/O peak × average write size"; columns "Extraction" / "Peak (all I/O as writes)" / "95th percentile (all I/O as writes)" / "Daily average (writes)"; window "Collection window: {{start}} → {{end}}"; assumptionAllWrites "Peak and 95th percentile assume every I/O is a write and the average write size applied at peak: may under-estimate if peak I/Os are larger"; rttNote "PowerStore Metro Volume: round-trip latency ≤ 5 ms (to confirm for PowerStoreOS 5.2)"; footer "Source: {{file}} — Summary (IOPS Peak, IOPS 95th Percentile, Avg Write IO Size, Avg Daily Write)". FR: "Estimation de la bande passante de réplication"; "Source : Live Optics Summary · pic d'I/O × taille d'IO moyenne en écriture"; "Extraction" / "Pic (tout l'I/O en écriture)" / "95e percentile (tout l'I/O en écriture)" / "Moyenne journalière (écritures)"; "Fenêtre de collecte : {{start}} → {{end}}"; "Le pic et le 95e percentile supposent que tout l'I/O est en écriture et que la taille d'IO moyenne s'applique au pic : peut sous-estimer si les IO du pic sont plus gros"; "PowerStore Metro Volume : latence aller-retour ≤ 5 ms (à confirmer pour PowerStoreOS 5.2)"; "Source : {{file}} — Summary (IOPS Peak, IOPS 95th Percentile, Avg Write IO Size, Avg Daily Write)".
- [ ] **Step 6:** Run the three test files + `npm run typecheck` → PASS.

### Task 5: End-to-end verification

**Files:** none new (uses Task 3 fixture).

- [ ] **Step 1:** `npm run typecheck && npm run lint && npm run test:run && npm run build` → all pass, coverage gate holds.
- [ ] **Step 2:** In the scratchpad, write a tiny script (outside the repo) that saves `buildLiveOpticsXlsx` output to a `.xlsx`, then `npm run pptx -- <that file> --out <scratchpad>/rep.pptx --lang en --quiet`; unzip and confirm the last slide's XML contains the strings produced by `fmtGbps`/`fmtGBps` for the synthetic input (100 000 IOPS × 32 KiB, Daily Write `86400000` MiB → peak 26.2144 Gb/s / 3.2768 GB/s, average 8.388608 Gb/s / 1.048576 GB/s). Compute the expected strings by calling the formatters in the script, never hardcode separators (the deck's decimal convention is set in `format.ts`). Use `86400000`, not `86400`, so the average column is non-zero. Delete nothing in the repo.
- [ ] **Step 3:** Manual dry run with the real client zip **from `~/Downloads` only, never copied into the repo**: `npm run pptx -- <client export zip> --out <scratchpad>/real.pptx --lang fr --quiet`; confirm the replication slide shows ≈ 18.2 Gb/s / 2.28 GB/s (peak), ≈ 6.2 Gb/s / 0.78 GB/s (P95), ≈ 1.9 Gb/s / 0.24 GB/s (average). Do not paste customer content into any commit or PR.
- [ ] **Step 4:** `rtk git status` shows no `.xlsx`/`.zip`/`.pptx` staged or untracked inside the repo.

## Calls made while planning (check these)

- Slide goes **last** in the deck (after the cluster slides), not after the overview.
- Average daily write is also shown in Gb/s and GB/s (spec said MiB/s; spec edited in Task 0).
- `start`/`end` are optional display fields; the four numeric fields are required.
- `drawHeaderRail` is exported from `contentionAnnex.ts` and reused (its own comment asks for sharing at the third consumer).
- Row cap of 6 files on the slide.

## Addendum 2026-12-05 — placement change (supersedes Task 4's slide)

User decision after Task 5: no separate slide. The estimate becomes a block on the
overview (all clusters) slide, one line per Live Optics file ("one value per file"),
at most 4 lines. Tasks 0–3 stand. Task 4 changes: `replicationSlide.ts` and
`addReplicationSlide` are removed; `addOverviewSlide(pptx, clusters, strings, replication?)`
draws the block (rows shrink by the block height); `contentionAnnex.ts` goes back to
its original state; the strings block loses `subtitle`/`columns`/`footer`. The deck's
slide count is unchanged by replication data.
