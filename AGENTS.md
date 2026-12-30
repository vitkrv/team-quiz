# AI Repository Guide

This guide is for AI coding agents and maintainers working in this repository. Keep it current when commands, project structure, or deployment steps change.

## Project Snapshot

- App: Cortex Rush, a real-time multiplayer trivia game.
- Frontend: React 18, Vite, Tailwind CSS, lucide-react.
- Backend/services: Firebase Auth, Firestore, Firebase Hosting, optional Analytics, and a Cloudflare Worker for ImageKit upload/delete authorization.
- Main app code lives in `src/`.
- Cloudflare Workers live in `imagekit-auth-worker/` for media and `pack-stats-worker/` for optional statistics.
- Firebase Hosting serves the production build from `dist/`.

## First Checks

Before editing:

1. Run `git status --short` and treat existing changes as user work unless the task says otherwise.
2. Read `package.json`, `README.md`, and any files directly related to the requested change.
3. Prefer small, scoped edits that match the current React component and utility patterns.
4. Do not commit, stage, deploy, or change versions unless the user explicitly asks.

For product or gameplay changes, read [the app baseline](docs/app-overview.md) and the affected sections of [the gameplay reference](docs/gameplay-reference.md). Preserve the documented role, scoring, and turn behavior unless the request changes it; update the reference alongside intentional behavior changes. Treat code as the evidence when checking whether a reference is stale.

## Current Product Surface

- Google-authenticated host, contestant, and spectator roles; English/Ukrainian UI.
- Owned/public packs with previews, ordered categories/questions, question/answer media, and optional prize images.
- Up to 30 contestants plus the host; category previews, question suggestions, host judging, and standard/True Competitive scoring.
- Late-buzz feedback, animated surprise contestant selection, wheel/table surprise scoring, score editing, and host history.
- Per-question text answers for all contestants, replaceable submissions, host-controlled freeze/reveal/judging, and custom per-answer points.
- Optional external HTML minigames on Text Answer questions. See the [minigame author guide](docs/minigame-author-guide.md) for embedding and messages.
- Host RPS side matches, final top-score tie-breakers, remembered rooms, and shared results. The host is excluded from contestant standings.
- Game show feedback on confirmed room changes and optional pack records, play counts and participant likes.

## Setup

Use Node.js 20 or newer, as required by Firebase 12.

Install dependencies:

```sh
npm install
```

Create local environment configuration:

```sh
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Fill `.env.local` with Firebase web app values and the deployed ImageKit auth Worker endpoint when using media uploads/deletions. Use `.env.production.local` for production-only overrides; `npm run build` explicitly uses production mode. Local env files are ignored by git and must not be committed. Restart Vite after changing them.

Firebase web app env keys:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

`src/firebase.js` checks API key, project ID, and app ID to decide whether to initialize Firebase; Google sign-in also needs the appropriate Auth configuration.

Additional configuration:

- `VITE_FIREBASE_APP_NAMESPACE`: Firestore namespace; `.env.example` uses `qa-showdown`, while the code fallback is `cortex-rush`. Keep it consistent with the intended dataset.
- `VITE_IMAGEKIT_AUTH_ENDPOINT`: required for media upload/delete operations, not text-only packs.
- `VITE_PACK_STATS_ENDPOINT`: optional base URL of the separate statistics Worker. Keep privileged credentials outside Vite.
- `VITE_PLATFORM_DONATION_URL` supplies a public HTTPS fallback for results without a valid frozen pack donation link. Leave it blank to disable platform donations. Never persist the fallback in Firestore.
- `VITE_FIREBASE_MEASUREMENT_ID`: optional Analytics; keep real values in ignored local env files.
- `VITE_APP_PUBLIC_URL`: optional production hostname reference for Analytics environment labels; invitation links use the current page URL.

## Run

Start the Vite dev server:

```sh
npm run dev
```

Preview a production build locally:

```sh
npm run build
npm run preview
```

The app needs valid Firebase config for authenticated/game flows. Without Firebase config, the app shows the setup-missing state.

## Build, Lint, And Verify

Run `node --test scripts/donation.test.mjs` for donation URL validation, recipient selection and local QR rendering. The storage suite covers cloning and retaining the pack URL at game start.

Agents may automatically run lint and production builds as part of implementation and fixes, including reruns after resolving failures. No additional permission is required for these two checks. This does not authorize deployment.

Agents may also run any read-only Git checks without additional permission, including status, diff, log, show, and whitespace checks such as `git diff --check`. This permission does not authorize staging, committing, or other Git operations that modify repository state.

Agents may automatically run non-browser testing and verification scripts as part of implementation and fixes, including reruns after resolving failures. They may start and stop a dedicated local Emulator required by those scripts, following the isolation requirements below. No additional request is needed for these checks; this permission does not authorize deployment or changes to production data.

Real-browser testing requires an additional explicit user request. Agents must not launch or control browser verification sessions, including headless browser tests, Playwright/Cypress runs, browser automation, or manual UI checks, based only on a general implementation or fix request. A test script that launches a real browser is subject to this restriction. Without an explicit request for browser testing, provide the user with the relevant manual checklist and leave those checks pending. This policy also applies to commands described in other repository documentation.

When browser testing is explicitly authorized, the coordinating agent must create a dedicated subagent and delegate all browser checks to it, including headless tests, Playwright/Cypress runs, browser automation, and manual UI verification. Use GPT-6.1 Sol with Medium reasoning (`gpt-6.1-sol`, `medium`); the model version may differ, but it must remain in the Sol class with Medium reasoning. The designated browser subagent performs the checks directly and reports its findings to the coordinating agent; it does not need to delegate them again. This delegation requirement does not replace the explicit user authorization required above.

After making changes, report lint/build and testing-script results, and provide relevant copy-ready commands and a short checklist for remaining checks. Distinguish user-reported results from agent-run results, and report unexecuted checks as pending. After fixing a reported failure, agents may rerun non-browser scripts automatically; browser reruns require explicit browser-testing authorization for the task. Reading source, reviewing diffs, and checking documentation links remain part of the agent's work.

In every summary of work that changes files under `imagekit-auth-worker/`, explicitly highlight those changes, including `imagekit-auth-worker/worker.js` when it is changed. This is a reporting reminder; it adds no verification or deployment restrictions.

Run `npm run test:gameplay` for deterministic gameplay policy and diagnostics tests (Node's built-in test runner; no Emulator or browser). See `docs/gameplay-development.md` for policy boundaries and opt-in local traces. Clock scheduling has deterministic non-browser checks: `node scripts/verify-server-clock.mjs` (no Emulator required). For changes to game storage/actions/rules, run the isolated Emulator checks with `npm run test:storage` (the existing `scripts/verify-game-storage.mjs` entry point) when prerequisites are available; otherwise report the blocker and provide the user with the commands. Setup and commands are in `docs/game-storage-validation.md`. This entry point includes storage, recap, buzzer, and wheel checks; do not run those modules separately.

Client performance/recovery checks run with `node scripts/verify-client-performance.mjs` without a browser or Emulator. They cover deadline hooks, grouped subscription recovery/data identity, preload queue limits, incremental cache behavior, upload settlement, and Worker error responses. See `docs/performance-validation.md` for the pending browser handoff and index/Worker release requirements.

The harness requires Java, the Firebase CLI, and a dedicated local Firestore Emulator. It targets `demo-game-storage`, requires a loopback `FIRESTORE_EMULATOR_HOST`, and loads this checkout's rules into the emulator project. Do not share that emulator with other active tests. It covers room reservations, concurrent starts/finishes, history permissions/pagination, frozen packs, player events, and legacy compatibility; it does not deploy rules or Hosting.

Agent-allowed checks for normal code changes (from the repository root):

```sh
npm run lint
npm run build
```

If `npm` is unavailable but Node and repository dependencies are installed, use:

```powershell
node node_modules/eslint/bin/eslint.js . --ext js,jsx --report-unused-disable-directives --max-warnings 0
node node_modules/vite/bin/vite.js build --mode production
```

For storage/actions/rules changes, with Java and the Firebase CLI installed, start the dedicated Emulator in PowerShell terminal 1 from the repository root:

```powershell
firebase emulators:start --only firestore --project demo-game-storage
```

In PowerShell terminal 2, also from the repository root (replace `8080` if the Emulator prints another port):

```powershell
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
node scripts/verify-game-storage.mjs
Write-Host "Verification exit code: $LASTEXITCODE"
```

Stop the Emulator with Ctrl+C when finished. Expected permission-denied messages from negative cases do not by themselves indicate failure; inspect the final summary and exit code. Share the commands run, their exit codes, the final summary, and any failed assertions or unexpected errors. For UI checks, share the role, language, viewport/device, steps, and observed behavior.

For documentation-only changes, agents review source accuracy and relative links, then run this Git whitespace check; lint/build are not needed to validate prose:

```powershell
git -c core.autocrlf=false diff --check
```

Manual verification should match the changed surface area. Common flows:

- Authentication: sign in with Google and sign out.
- Pack management: create, edit, delete, and mark packs public/private.
- Media: attach, save, replace, remove, and view image/audio/video question media.
- Game host flow: create a room, start a game, advance questions, finish the game.
- Player flow: join by room code or shared `?room=` link, answer questions, view results.
- Spectator/final-results link flow: open a shared `?game=` URL after a game has results.
- Responsive UI: check desktop and mobile widths for changed screens.
- Game mechanics: standard/competitive wrong answers, late-buzz feedback, surprise draw and wheel/table scoring, side-match/final RPS, and host exclusion from standings.
- Storage lifecycle: concurrent start, frozen content after source edits, host history loading/older pages, participant/spectator refresh, and retained results after explicit finish deletes the snapshot. Check legacy rooms separately.

For Firestore security rule changes, Emulator validation of the checked-in rules is required before considering them verified; agents may run it under the policy above. For Worker changes, include both frontend media calls and ownership authorization in the verification plan, following the [Worker guide](imagekit-auth-worker/README.md); browser checks still require an explicit request. Deploy only when explicitly requested, using the commands below; `wrangler tail` can inspect deployed Worker logs.

## Deployment

For pack statistics, follow the [statistics release guide](pack-stats-worker/README.md). Run `node --test scripts/pack-stats-config.test.mjs` and `wrangler deploy --dry-run --config pack-stats-worker/wrangler.toml` locally. The default `wrangler deploy` from `pack-stats-worker/` targets production. Keep all five settings in Cloudflare Secrets and use ignored `.dev.vars` for local testing. The ordered recap recovery index must be ready before enabling the statistics Worker. Run a read-only preview before an authorized historical import. Deployment, secret updates and cloud data writes require explicit authorization. The local storage suite includes statistics fixtures.

Build the app before Firebase Hosting deploys:

```sh
npm run build
firebase deploy --only hosting
```

Deploy Firestore rules separately when `firestore.rules` changes:

```sh
firebase deploy --only firestore:rules
```

Deploy the ImageKit auth Worker from `imagekit-auth-worker/` after Worker code or secret changes:

```sh
wrangler deploy
```

Do not deploy unless the user explicitly asks.

Coordinate storage-related rule and frontend releases. Older clients must reload before creating new-format rooms. No migration or TTL configuration is required for the current storage model. New rooms use immutable `scoreHistoryVersion: 1`; their history writes include derived `details.isScoreChange` and normalized `details.batchIndex`. The direct player-history query requires the composite index in `firestore.indexes.json`. Deploy updated rules and this index only when explicitly authorized, confirm the index is ready before releasing the frontend, and reload older clients. Games without the marker hide recent score changes without migration.

## Repository Map

- `src/App.jsx`: top-level auth, routing-like view state, room URL handling, and Firebase listeners.
- `src/views/`: main screens.
- `src/views/game/`: game room, board, active question, and results screens.
- `src/components/`: reusable UI and media components.
- `src/actions/gameActions.js`: Firestore writes and game state transitions.
- `src/actions/gameStorage.js`: Atomic history writes, legacy compatibility and frozen-pack references.
- `src/actions/textAnswerActions.js` and `src/utils/textAnswerPolicy.js`: atomic all-player text submissions, frozen review, and per-answer scoring policy.
- `src/actions/buzzerActions.js` and `buzzerState.js`: policy-v1 submissions, penalties, host finalization, and atomic race lifecycle.
- `src/hooks/useBuzzer.js` and `src/utils/buzzerPolicy.js`: local reaction origins, shared timing, and buzzer feedback.
- `src/actions/gameRecap.js`: Atomic recap projections and immutable profile achievement finalization.
- `src/hooks/useGameRecap.js`: Results summary and score-progression loading.
- `src/services/resultHistory.js`: session-scoped incremental score/achievement reads, cleared on auth identity changes; profile loading retains best-award records after a complete initial paged scan.
- `src/hooks/useDeadlineClock.js` and `src/components/AnswerTimer.jsx`: deadline-driven gameplay refreshes and isolated visual countdown updates.
- `src/utils/mediaTransport.js` and `src/utils/preloadQueue.js`: bounded media transport and prioritized, deduplicated preloading.
- `src/actions/roomActions.js`: Room-code reservation, room creation and atomic game start.
- `src/services/`: analytics and ImageKit/media storage integration.
- `src/hooks/`: reusable React hooks.
- `src/hooks/useRoomSubscription.js`: active-room listener metadata, foreground recovery, bounded retries, and connection status.
- `src/utils/roomSubscription.js`: testable room recovery controller with independent read-only server probes after 30 seconds without confirmation while visible/online; normal idle budget is two room reads per minute, with no document writes.
- `src/hooks/useGamePack.js`: one-time frozen-pack loading per version/load, retries, and legacy/finished-room fallbacks.
- `src/hooks/useGameHistory.js`: host dialog history subscription and cursor pagination in pages of 50.
- `src/utils/`: pure helpers.
- `src/utils/gameResults.js`: contestant filtering, top-score ties, and final-result availability.
- `src/i18n.jsx`: translation data and helpers.
- `firestore.rules`: Firestore authorization model.
- `src/utils/packStatistics.js`, `pack-stats-worker/` and `scripts/import-pack-stats.mjs`: shared eligibility, authenticated statistics API, scheduled recovery and operator import. Use the stable game ID for deduplication.
- `src/utils/gameMoments.js` and `src/hooks/useGameMoments.js`: confirmed gameplay feedback. Preserve reduced motion, pending-write suppression and reconnect baselines.
- `imagekit-auth-worker/worker.js`: Cloudflare Worker that authorizes ImageKit operations through Firebase ID tokens and Firestore REST.
- `scripts/verify-game-storage.mjs` and `docs/game-storage-validation.md`: isolated storage/rules integration checks and release verification guidance.

## Coding Conventions

- Use functional React components and hooks.
- Keep Firebase reads/writes centralized in existing action/service patterns when practical.
- Keep translation-facing strings in `src/i18n.jsx` instead of hardcoding new user-visible copy.
- Use lucide-react icons when adding icon buttons or UI controls.
- Follow existing Tailwind utility style and avoid broad visual rewrites for narrow tasks.
- Use app-styled custom modals for confirmations. Do not introduce browser-native `confirm()` / `window.confirm()` dialogs. For new alerts or input requests, use the app's inline feedback or custom modals instead of `alert()` / `prompt()`.
- Follow [DeletePackDialog.jsx](src/components/DeletePackDialog.jsx), [DeleteRoundDialog.jsx](src/components/DeleteRoundDialog.jsx), and [MediaPasteDialog.jsx](src/components/MediaPasteDialog.jsx) for dialog styling and accessibility: translated copy, a labeled dialog, keyboard focus containment/restoration, background scroll locking, and a safe initial focus on Cancel. Cancel, Escape, and backdrop dismissal must not execute the confirmed action; preserve existing confirmation steps and run destructive work only after final confirmation.
- Preserve existing real-time listener cleanup patterns.
- Validate external inputs and URL/query values before using them in Firestore paths or UI state.
- Do not place secrets in frontend code, docs examples with real values, or committed env files.

## Data And Security Notes

- Question packs are owner-only by default unless marked public.
- Only the Google-authenticated pack owner should be able to edit/delete their packs and manage associated media.
- The Worker receives Firebase ID tokens from the app and checks ownership through Firestore REST before signing uploads or deleting media.
- Media delete/replace behavior depends on both app code and Worker authorization. Verify both sides when changing media flows.
- Firestore paths use `artifacts/{appId}/...`; keep `appId` and `VITE_FIREBASE_APP_NAMESPACE` behavior in mind when debugging data visibility.
- Stable room document IDs are distinct from reusable six-digit invitation codes. Keep code reservation and join resolution transactional through `roomActions.js`; legacy numeric room IDs stay reserved so old links remain valid.
- New rooms use `dataVersion: 2`, `packSummary`, and `packVersionId`; do not reintroduce embedded `pack` or `history`. Start freezes the latest accessible saved source pack in `gamePackVersions`; explicit finish atomically deletes it and retains results. Leaving or exhausting the board does not delete it.
- Use `gameStorage.js` helpers for atomic action/history writes and transaction pack reads. Complete transaction reads before writes. Preserve legacy embedded pack/history behavior without migrating existing rooms.
- New-format history is append-only under `rooms/{gameId}/history`, readable only by the host (not unrelated admins). Player buzz/surprise events must accompany their validated action. Enable history subscriptions only while the host dialog is open.
- Frozen packs still expose full answers to authorized readers; hiding answers in the UI is not confidentiality. Room-update rules do not independently enforce every gameplay/scoring rule.

New rooms use immutable `buzzerPolicyVersion: 2` with host-only lobby timing controls in both scoring modes. Keep race transitions atomic. Players update only their own attempt and append their UID in the same write. Preserve the first accepted timestamp deadline and allow early host resolution only after all remaining contestants submit. Personal penalties stay local and count toward reaction time. Report early presses separately for history and recap. Trust client reaction times and host ranking. Preserve v1 and unversioned rooms without migration.

## Dependency Guidance

- Prefer existing dependencies before adding new ones.
- If a new package is necessary, explain why, update `package-lock.json`, and run lint/build checks.
- Avoid adding test or build tooling unless the task requires it or the user asks.

## Known Gaps

- Node's built-in test runner covers gameplay transition policy and diagnostics (`npm run test:gameplay`); no browser E2E suite is configured. A focused Firestore Emulator integration harness covers gameplay, game history and frozen-pack storage (`npm run test:storage`).
- Firebase, ImageKit, and Google sign-in flows require configured external services for full manual verification.
- Abandoned-game snapshot cleanup, external media retention, and automatic host migration are not implemented.
