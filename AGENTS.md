# AGENTS.md

Single-package React 18 + TypeScript SPA (Vite 7) backed by Firebase Realtime Database, deployed to GitHub Pages. UI copy is pt-BR.

## Commands

- `npm run dev` — Vite dev server on `http://localhost:5173`.
- `npm run typecheck` — `tsc --noEmit`; covers only `src/` and `vite.config.ts`, **not** `rules-tests/` or the Vitest configs.
- `npm test` — 41 unit tests under `src/**/*.test.ts`; no emulator needed.
- `npm run test:rules:emulator` — 23 RTDB rules tests. Starts the emulator through `npx --yes firebase-tools` and runs `vitest.rules.config.ts`.
- `npm run test:rules` — rules tests only. Requires an emulator already listening on `127.0.0.1:9000`; otherwise every test fails with `ECONNREFUSED`.
- `npm run build` — typecheck + production build into `dist/`.
- No lint or formatter scripts exist. `typecheck` and the test suites are the gates.
- Node: `.nvmrc` says 20, but `package.json` requires `^20.19.0 || >=22.12.0` (Vite 7).

## Backend selection (easy to break)

- `src/services/roomService.ts` picks the backend at module load. Export `roomService` is the only backend entrypoint UI code should import; importing `firebaseService`/`localService` directly breaks demo mode.
- Missing **any** of `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_DATABASE_URL`, `VITE_FIREBASE_PROJECT_ID` silently switches the app to the local demo backend (`localStorage` + `BroadcastChannel`) — no error is shown. A build with missing CI secrets still succeeds, but deploys a demo-only app.
- Only those 3 vars are gated. A blank `VITE_FIREBASE_AUTH_DOMAIN`/`APP_ID` still selects Firebase and can fail at runtime.
- Identity: Firebase mode uses the Auth `uid`; local mode uses a per-tab id from `sessionStorage` (so two tabs are two participants). Never trust ids persisted by the browser.

## Non-obvious invariants

- Votes intentionally survive presence removal so a reload restores the voter's own vote. Filter with `filterVotesByPresence` (`src/lib/votes.ts`) for display/stats; do **not** strip votes inside `normalizeRoom`.
- Host order is owner (if present) → current host (if present) → earliest participant (`src/lib/host.ts`). `normalizeRoom` deliberately keeps a stored `hostId` even if that participant is gone; clearing it breaks abandoned-host takeover.
- Presence cleanup relies on a `pagehide` REST DELETE with `keepalive` plus `onDisconnect`. `React.StrictMode` is intentionally omitted in `src/main.tsx`: its double-mount would run join/leave effects twice and churn participants.
- `forceLongPolling()` runs before `getDatabase()` on purpose (corporate VPN/proxy support). Do not remove or reorder it.
- `HashRouter` and Vite `base: './'` are required for GitHub Pages subpath deploys. Do not switch to `BrowserRouter` or an absolute base.
- Role literals are `VOTER` / `OBSERVER`; vote literals must match `CARD_VALUES` (`src/config/cards.ts`) including `?` and `☕`.

## Rules and tests

- `database.rules.json` enforces `auth.uid`, host-only reveal/reset/timer, and the vote regex. Any change to stored shape or vote values must be mirrored in `database.rules.json`, `rules-tests/room.rules.test.ts` (project `demo-pc3-poker`), and `src/services/normalize.ts`.
- Keep unit and rules configs separate: `vitest.config.ts` excludes `rules-tests/`; `vitest.rules.config.ts` runs files sequentially because they share one emulator.

## Docs / deploy

- `README.md` and `docs/` are useful but stale on the auth/host work (they still describe browser UUID identity and omit `ownerId`). Trust `src/config/firebase.ts`, `src/lib/host.ts`, `src/services/*`, and `database.rules.json`.
- Pushing to `main` triggers `.github/workflows/deploy.yml`, which builds with `VITE_FIREBASE_*` secrets and force-publishes `dist/` to `gh-pages`.
