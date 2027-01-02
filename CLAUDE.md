# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project purpose

vsizer ingests an RVTools or Live Optics export and produces a factual VMware cluster utilization
PowerPoint deck. **The whole pipeline runs in the browser — uploaded files must never leave the
client.** Treat that constraint as a hard product invariant when adding features (no fetches that
ship workbook bytes, no telemetry of parsed contents, no `localStorage` persistence of dataset rows).

## Commands

```bash
npm run dev            # http://localhost:5173/vsizer/ (note the /vsizer/ base)
npm run build          # tsc -b && vite build
npm run typecheck      # tsc --noEmit
npm run lint           # biome check . (npm run lint:fix to apply)
npm run test:run       # vitest, single pass
npx vitest run src/engines/parser/adapters/rvtools.test.ts   # one file
npx vitest run -t "physicalGhz"
npm run pptx -- <file> [--out deck.pptx] [--lang en] [--quiet]   # headless CLI
```

CI (`ci.yml`, reusable workflow from `fjacquet/ci`) runs `typecheck → lint → test:run → build`; `deploy.yml` publishes Pages, `container.yml` the nginx image (`npm run build:container` uses base `/`). `tsc -b` (inside `build`) also covers `vite.config.ts`, which `npm run typecheck` does not: **run `npm run build` before pushing.**

## Architecture

React 19 + TypeScript + Vite, single page. Layers, with path aliases in `vite.config.ts`, `vitest.config.ts` and `tsconfig.app.json`:

- `src/engines/` — pure domain logic; **all non-trivial logic belongs here**
  - `ingest.ts` — `ingestDataset`, shared by app and CLI
  - `parser/` — zip extraction, SheetJS, source detection (RVTools vs Live Optics), per-source adapters, Zod validation at the trust boundary, cross-file cluster de-duplication
  - `aggregation/` — estate and per-cluster math, DR reservation, contention, replication
  - `graph/` — dependency graph (2D/3D view)
  - `export/pptx/` — `pptxgenjs-plus` deck
- `src/utils/` — small helpers. Only `engines/` and `utils/` are gated by coverage thresholds (ADR-0005)
- `src/store/` — thin Zustand stores; `datasetStore.ts` is the source of truth for the dataset and export selection
- `src/components/`, `src/hooks/`, `src/types/`
- `src/cli/pptx.ts` (`vsizer-pptx`, run via `tsx`) — same pure functions as the React hooks, so CLI and app produce an identical deck; no network calls. Default language `fr`

`docs/adr/` is the decision log (append-only). **Read the relevant ADR before changing non-trivial behaviour.** `docs/PRD.md` holds product requirements.

## Rules and traps

- Never persist `vinfo`/`vhost` rows to `localStorage` or the URL (ADR-0004).
- Deck text is factual only: no verdicts, recommendations or "good/bad" framing (ADR-0003).
- Utilization percentages are converted with `toRatio` according to the source format, never guessed from the value: a cell of `1` is 1 %.
- A cluster marked stretched reserves 50 % of physical CPU and RAM (ADR-0007); utilization and vCPU:pCPU ratios use post-reservation capacity (ADR-0009, ADR-0011), capacity-weighted.
- `xlsx` comes from the SheetJS CDN tarball (ADR-0002). Do **not** `npm install xlsx`: the npm package is stuck at 0.18.5 with known CVEs.
- The Midnight Executive palette lives twice: `src/index.css` tokens and `src/engines/export/pptx/theme.ts`. Keep them in sync. The deck stays on it whatever the app theme.
- Theme is class-based (`<html class="dark">`, set by `public/theme-init.js` then `useTheme()`): new components need both light and `dark:` colour classes.
- The Pages CSP is a `<meta>` injected at build time in `vite.config.ts`, mirroring `docker/security-headers.conf` (ADR-0020). Change both.
- PWA updates prompt the user: a silent reload would drop the in-memory dataset.

### i18n

FR + EN, namespaces listed in `src/i18n/index.ts`, bundled at build time. Every UI string goes through `t()` with a key in **both** `locales/en/<ns>.json` and `locales/fr/<ns>.json`; there is no missing-key gate, so review the FR view by hand.

## Conventions

- Strict TS with `noUncheckedIndexedAccess`, `verbatimModuleSyntax` (use `import type`), `erasableSyntaxOnly` (no enums or `namespace`). Narrow instead of `!`.
- Aliases `@/*`, `@engines/*`, `@components/*`, `@store/*`, `@types/*`, `@utils/*`, `@hooks/*`: always with a sub-path. `@types/*` shadows npm's `@types/` namespace.
- Biome: single quotes in JS/TS, no semicolons, 2 spaces, 100 columns.
- Tests live next to source as `*.test.ts(x)`; setup in `src/test/setup.ts`.
- `FallbackProps.error` is `unknown`: narrow with `instanceof Error`. Reuse the `sonner` `<Toaster />` mounted in `App.tsx`.
- `manualChunks` in `vite.config.ts` uses the function form on purpose: the object form fails under `tsc -b`.
