# Cortex Rush

Cortex Rush is a real-time multiplayer trivia game built with React, Tailwind CSS, lucide-react, and Firebase.

Question packs are owner-only by default. Authors can mark a pack as available to everyone so any signed-in user can host a room with it. Only the Google-authenticated author who created a pack can edit or delete it.

## Features and game flow

- Google sign-in and English/Ukrainian interfaces.
- Packs with 1–3 ordered rounds, round tabs, category/question reordering within each round, board previews, image/audio/video questions and answers, and optional concealed/revealed prize images.
- Host-led rooms for up to 20 contestants plus the host, with six-digit invitations, remembered rooms, and spectator support after play starts.
- Category previews, a shared question board, contestant question suggestions, and host judging/reveal controls. Questions use Buzz by default or optional text answers for all contestants; the host judges every answer. The app does not automatically evaluate answers or provide voice chat.
- Text Answer questions can embed an [HTML minigame](docs/minigame-author-guide.md) and automatically submit its result for host judging.
- Standard scoring or optional True Competitive Mode with wrong-answer deductions and early-buzz delays. New rooms allow buzzing throughout a two-second collection window and rank device-reported local reaction times; accepted losing presses retain personal reaction-gap feedback.
- Surprise questions with animated contestant selection and wheel or hidden-table scoring; host score adjustments and paginated game history.
- Rock-paper-scissors side matches and final top-score tie-breakers, plus shareable results that exclude the host from contestant standings.
- Live buzz, judgment, score, rank, round and winner effects with reduced-motion support.
- Optional lifetime pack records, play counts, participant likes and sorting by popularity.

To play, sign in, create or choose an owned/public pack, host a room, and share its invitation. Start with at least one contestant, advance the category previews, then open and judge questions. Explicitly finish the game to retain results and release its frozen pack snapshot. Detailed rules and role boundaries are in the [gameplay reference](docs/gameplay-reference.md).

## Setup

Use Node.js 20 or newer (required by Firebase 12). The frontend uses the modular Firebase SDK and Vite's existing production build targets.

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` from `.env.example` and fill it with your Firebase web app config.
   For production builds, put production-only values in `.env.production.local` so Firebase and Analytics config stays out of the public repository.
   Keep `VITE_FIREBASE_MEASUREMENT_ID` empty in committed example files and set the real value only in ignored local env files.

   Use a consistent `VITE_FIREBASE_APP_NAMESPACE` for the intended dataset. The supplied example uses `qa-showdown`; when unset, the code defaults to `cortex-rush`. Changing it changes the Firestore data paths. Optional `VITE_APP_PUBLIC_URL` identifies the production hostname for Analytics environment labels.

3. In Firebase Console, open Authentication, click Get started if Auth has not been initialized yet, then enable the Google provider under Sign-in method.

4. Deploy or paste the rules in `firestore.rules` into Firestore Rules.

   ```sh
   firebase deploy --only firestore:rules
   ```

5. Deploy an ImageKit auth endpoint.

   Firebase Functions are not required. The app calls the URL from `VITE_IMAGEKIT_AUTH_ENDPOINT` to get ImageKit upload signatures and to delete replaced/removed files. Follow the Cloudflare Worker guide in `imagekit-auth-worker/README.md`.
   After changing Worker code or secrets, run `wrangler deploy` again.

6. Add the deployed endpoint URL to `.env.local`:

   ```env
   VITE_IMAGEKIT_AUTH_ENDPOINT=https://your-worker.your-subdomain.workers.dev
   ```

7. Start the app:

   ```sh
   npm run dev
   ```

   The ImageKit endpoint is needed to upload or delete managed files. Authors can also use **Attach from link** for question and answer media hosted on their own HTTPS server. Linked files play directly from that server. Restart Vite after changing environment values.

## Donations

Pack owners can set a public HTTPS donation link in **Additional settings** and save it with the pack. A clone inherits the link and its new owner can change or remove it. Each game keeps the pack link saved at start, even after the source pack is edited or deleted.

Set `VITE_PLATFORM_DONATION_URL` in `.env.local` or `.env.production.local` to a public HTTPS page for supporting Cortex Rush. Leave it empty to disable the fallback. Vite includes this value in the client build, so keep secrets out of the URL. Restart Vite locally or rebuild and release the frontend for production changes. Older results without a valid pack link also use this setting.

With a valid platform URL, the main menu shows a donation jar before Profile. Open it to see the platform QR code and donation link immediately.

Release the updated Firestore rules before the frontend. Hosts should reload before starting games with donation links. See the [donation checks](docs/game-storage-validation.md#donation-links).

## Pack statistics

Set `VITE_PACK_STATS_ENDPOINT` to the base URL of the [pack statistics Worker](pack-stats-worker/README.md) to enable discovery, lobby records and post-game likes. Leave it empty to run without this service. It has separate credentials and deployment from ImageKit. The Worker and import use `jose` for authentication.

During `npm run dev`, Vite forwards `/api/stats/v1/...` to the configured Worker. Include the exact local origin (for example `http://localhost:5173`) in the Worker's `ALLOWED_ORIGINS`. Vite supplies the local origin when missing. Restart Vite after changing the endpoint. Preview and production builds use the Worker directly. Local likes and game finishes still write to the configured service.

The host pack list reuses each successful statistics summary for five minutes in the current tab. Reopening the list fetches only missing or expired summaries. Viewing game statistics on the results screen or toggling a like invalidates that pack. Reloading the page or switching accounts clears the cache. Lobby and results requests always go to the Worker.

The [release guide](pack-stats-worker/README.md) covers the Firestore index, service account, historical preview and import, recovery checks and rollback. A frontend build alone does not import old games or deploy the Worker.

## Scripts

- `npm run test:gameplay` runs deterministic gameplay policy and local diagnostics tests with Node's built-in runner.
- `npm run test:storage` runs the existing integration harness against a dedicated local Firestore Emulator; set `FIRESTORE_EMULATOR_HOST` first.

See [changing and diagnosing gameplay](docs/gameplay-development.md) for policy
boundaries, regression coverage and opt-in local transaction traces.

- `npm run dev` starts the Vite dev server.
- `npm run build` creates a production-mode Vite build in `dist` for Firebase Hosting.
- `npm run preview` previews the production build.
- `npm run lint` runs ESLint.
- `node scripts/verify-client-performance.mjs` runs deterministic client timing, subscription, cache, and media-transport checks without a browser or external services.

Performance and recovery changes, release notes, and a copy-ready browser-testing
handoff are documented in [performance validation](docs/performance-validation.md).

## Verification and deployment

For code changes, run `npm run lint` and `npm run build`, plus `npm run test:gameplay` for gameplay policy/diagnostics changes. Manually check the affected host, player, and spectator flows when browser testing is authorized. No browser E2E suite is configured. Storage, game-action, and Firestore-rule changes also have a focused [Firestore Emulator validation harness](docs/game-storage-validation.md), using a dedicated local emulator and the `demo-game-storage` project.

For documentation-only edits, verify source accuracy, relative links, and `git diff --check`.

To publish the frontend, build first, then deploy Hosting:

```sh
npm run build
firebase deploy --only hosting
```

Rules deploy separately with `firebase deploy --only firestore:rules`; coordinate rules and frontend changes for storage releases. Deploy Worker changes from `imagekit-auth-worker/` using the [Worker guide](imagekit-auth-worker/README.md). These deployment commands require the corresponding CLI, account access, and intended target project; lint/build and emulator validation do not deploy anything.

## AI / Agent Guide

Repository operating guidance for AI tools lives in `AGENTS.md`. Update it when build, test, run, verification, or deployment workflows change.

Product and gameplay references for reviewing manual or AI-generated changes:

- [App overview and change baseline](docs/app-overview.md)
- [Game modes and gameplay reference](docs/gameplay-reference.md)
- [New Question Pack theme — fill-in brief](docs/pack-theme-brief.md)
- Additional themes: [Cosmic Voyage](docs/pack-theme-cosmic.md), [Movie Premiere](docs/pack-theme-cinema.md), [Winter Lodge](docs/pack-theme-winter.md), [Neon Arcade](docs/pack-theme-arcade.md)
- Completed theme briefs: [Default](docs/pack-theme-default.md), [Halloween](docs/pack-theme-halloween.md), [Musical Matcha](docs/pack-theme-music.md)

## Room identity and invitation codes

New games use stable Firestore document IDs. Six-digit invitation codes resolve through
`artifacts/{appId}/public/data/roomCodes/{code}` and are reserved atomically with the game.
Creation tries at most 10 code candidates; codes belonging to finished games may be reused.
Results links (`?game=<gameId>`) and remembered rooms retain the stable ID, so reuse does
not redirect an old results link. Legacy six-digit room documents and their links remain
supported, and their codes are never reused.

Validate and deploy the updated `firestore.rules` together with this frontend release.
Older clients must reload to create rooms after the new rules are deployed.

## Game history and frozen packs

New rooms use `dataVersion: 2`. The live room contains pack display metadata and a
`packVersionId`, without embedded history or question-pack content. When the host
clicks **Start Game**, a transaction freezes the latest saved source pack in
`artifacts/{appId}/public/data/gamePackVersions/{versionId}` and initializes the board.
The snapshot cannot change during play. Participants and spectators fetch that same
version once per load; ordinary room updates do not resend it.

History events live in `rooms/{gameId}/history/{eventId}` under the same data root.
Only the game host can read them, including when an unrelated user is an admin.
The host dialog subscribes to the newest 50 events while open and loads older pages
on demand. Players can append their own validated buzz and surprise-scoring events
atomically with the action, but cannot read any history. Event documents cannot be
edited or deleted by clients.

Finishing a new-format game atomically deletes its pack snapshot and records the
final event. The room retains scores, champion information and display metadata, so
results links work without the pack. Leaving a game or finishing all questions does
not delete the snapshot: the host must explicitly finish the game. Abandoned-game
cleanup is deferred.

Existing rooms retain embedded packs/history and their previous behavior, including
history visibility in shared payloads. No migration is performed. Full frozen packs
still include answers for every participant; answer secrecy and retaining external
media files are separate work.

Validate and deploy `firestore.rules` with the frontend release. Older clients must
reload before creating new rooms; neither rules nor hosting are deployed by the
validation commands. See [storage validation](docs/game-storage-validation.md).

## Post-game recap and achievements

New games also use `recapVersion: 1`. Gameplay atomically maintains separate recap
statistics and score entries. Results show eight possible achievements (shared on
ties), performance by player/category, and score-progression charts. The all-player chart
below achievements shares one event timeline, with player colors and an interactive legend;
selecting a line or legend entry highlights that player. English and Ukrainian
are supported.

Finishing saves each awarded player's achievement details, game ID, invitation code,
and completion date under their profile's `gameAchievements` subcollection. It freezes
the recap and deletes the frozen pack in the same transaction, so achievements and
performance statistics survive pack deletion. Question/answer content and media are
not retained in the recap.
Open **My Profile** beside the main menu account controls to save a username and
view the best saved achievement of each earned type. The highest value wins,
except closest-late awards use the smallest positive gap. Equal values keep the
most recent game, with game ID breaking date ties. Other occurrences stay saved
but are hidden on the profile.
Usernames are private account preferences of 1–18 characters, with surrounding
whitespace trimmed and no uniqueness requirement. They appear on the menu and
prefill the editable join-game nickname. New rooms automatically use the host's
profile username, falling back to the Google display name, email prefix or localized Host label.
Existing room names and historical results do not change. The profile includes
award values, completion dates, and stable game-results links, without performance
recaps or charts. Only the signed-in user's profile is available in this UI.
Existing games without the recap marker show only
their original results, with the compact layout; no historical awards are inferred.

Deploy the updated rules and frontend together when authorized. Run the existing
storage validation command to include the recap/achievement scenarios.

## Firebase Auth Troubleshooting

`auth/configuration-not-found` means the Firebase project in `.env.local` does not have Authentication configured for the requested sign-in method. Enable Google sign-in for that same project, verify the `VITE_FIREBASE_PROJECT_ID` value matches it, and restart the Vite dev server after changing `.env.local`.

`Missing or insufficient permissions` means Firestore Security Rules are still denying the write. Deploy `firestore.rules` to the same Firebase project used by `.env.local`, then retry saving the pack.

## Buzzer policy v1

Concurrent submissions update only their own contestant entry. Competing opening
requests recover against the first accepted server timestamp without replacing
other attempts or extending the deadline. Gated question videos retry muted when
sound autoplay is blocked, with a local unmute action; new questions and host
replays reset stale media state. The active room performs an independent server
freshness read after 30 seconds without confirmation while visible and online.
Normal idle probing costs up to two room reads per minute per client and no
document writes; recovery listeners and rule reads can add cost. See the
[validation checklist](docs/game-storage-validation.md#playback-buzzer-concurrency-and-room-recovery).

New rooms use `buzzerPolicyVersion: 1` and a bounded `rooms/{gameId}/buzzer/current` document. The first server-committed submission starts a two-second collection window. Eligible players can still press Buzz or Space during collection. A delayed client keeps a one-second local opportunity from its enabled-button render, ending immediately when a winner is announced; refresh restores the existing timing instead of restarting it. This local grace does not extend server acceptance: presses committed after the deadline receive neutral too-late feedback and cannot change the result. Genuine save failures receive connection/error feedback separately. The host resolves accepted submissions by reported local reaction duration, then server acceptance timestamp and player ID. Device measurements and host ranking are trusted; there is no new backend service or latency estimate. Shared penalties apply to button and Space, and the answer countdown begins only when the winner is finalized. Existing rooms keep their previous policy.

Rules and frontend require a coordinated release; older clients must reload before creating new rooms. No migration or new indexes are required. The existing storage verification command also runs `scripts/verify-buzzer.mjs`. See the [gameplay reference](docs/gameplay-reference.md#4-ordinary-question-sequence) for refresh, penalties, deadlines, and host recovery.

## Text answers for all players

Enable **Text answers for all players** on a single question in either pack editor
mode. Buzz remains the default; Text Answers and Surprise cannot be combined.
Contestants explicitly send or replace a 1–40 character answer. The host closes
answering with a two-second hold, then clicks **Reveal answers** once for the first
answer. The host can use up/down arrows in the answer overview to reorder
unpresented answers; the current visible answer and judged rows stay fixed.
Each judgment automatically shows the next player's answer, with customizable
points reset for each player. The official answer appears after all judgments. See the
[gameplay reference](docs/gameplay-reference.md#text-answers-for-all-players).

Validate the checked-in rules through `npm run test:storage`, then release rules
before the frontend only when deployment is authorized. Older clients must reload
before playing text-enabled packs. No migration, index, or Worker release is needed.

For private bulk review, enable **Assess all at once** on a text-answer question.
The host edits signed points for every answer, then **Reveal results** applies all
scores together and shows everyone a names/answers/points table. A checkbox below
the review table defaults on; turn it off to show participants only names and points. Positive points
count as correct, negative as incorrect, and zero is neutral. Sequential assessment
remains the default. Saved drafts survive refresh; hidden review is UI-only.
Updated rules must precede the frontend release, and older clients must reload.

## Pack rounds

The pack editor offers **Form** and **Table** modes over the same draft. Form is
the initial default; the last choice is remembered on this device for the signed-in
owner. Switching modes retains the current round and unsaved edits. Both modes
open existing packs, including older single-round packs, and share validation,
saving, preview, media, sharing, surprise settings, and prize images.

At widths of 1024 px and above, Table mode places categories in editable column
headers and questions in board cells. Selecting a cell opens a spacious editing
dialog with Question and Answer side by side on desktop. Previous/Next controls
move through the current category. Questions follow category order, allowing different counts and point
values. Below 1024 px, the editor automatically uses Form mode. Table selection is
disabled on small screens; the desktop mode preference is retained and restored
when returning to a wider viewport. Resizing retains the current round and draft;
active media work finishes before the automatic switch.
Returning to the board retains edits; use Save for text changes.
Media actions keep their existing immediate persistence. Switching modes/rounds
is blocked during media work or clipboard confirmation. Spreadsheet import and
bulk paste are unavailable. See the [editor verification checklist](docs/app-overview.md#pack-editor-verification).

Packs contain one to three ordered rounds. Each round requires at least one category;
each category requires at least one question. Round tabs support adding and deleting
rounds, with a board preview for the selected round. Categories and questions cannot
move between rounds. Existing packs are interpreted as one round and converted when
saved in the editor; active legacy games need no migration.

All rounds are frozen together at Start Game. After completing a round and continuing
past its last answer, everyone sees cumulative standings. Only the host can start the
next round and its category previews. Negative scores, the selection turn, statistics,
streaks, and achievements carry across rounds. Only the final round uses the usual
final-results/tie-breaker flow. Early finish remains available during a round break.

This feature requires coordinated frontend, Firestore rules, and ImageKit Worker
releases. Update the compatible Worker and rules before publishing the new frontend;
older clients must reload before editing or playing multi-round packs. No migration
or new indexes are required. Deploy only when explicitly authorized.

## Question pack cloning

Apply the Firestore rules and update `imagekit-auth-worker/worker.js` before enabling the new client. Use the same Firebase project and app namespace for all three. Refresh old editor sessions before enabling the flag. No migration or extra Worker secrets are required.

Set the boolean `canClonePacks` to true manually on `artifacts/{appId}/users/{uid}` and reopen Create Game. A missing or false value disables new clones. In another owner's public pack preview, **Clone pack** creates a private copy under the signed-in account. The new owner can edit and publish it. Removing the flag leaves existing copies under that owner's control. The flag gates this workflow and shared file registration. Public pack content remains readable.

### Media and manual cleanup

Only cloned ImageKit files have records under `artifacts/{appId}/public/data/sharedMedia/{fileId}`. The document ID is the ImageKit file ID. The members map associates pack IDs with owner IDs. A file used in multiple slots has one entry per pack. External links are copied as links. Active games do not retain files independently.

- **active** means at least one saved pack still needs the file. Keep the file even if the original pack was deleted.
- **manual** means the last reference belonged to a clone. The clone owner cannot delete the original upload.
- **pending** means the original owner released the final reference. Allow an outstanding deletion to finish before investigating an old pending record.
- **failed** means the cleanup attempt failed. Check the reason, updatedAt and originalPackId fields. There is no automatic retry.

For manual cleanup, verify that members is empty and check saved packs for the file ID, including hidden and revealed prizes, question and answer media, and legacy categories. If usage is uncertain, keep the file. Match the file ID and filePath in ImageKit before removing the unused file. Confirm the file is gone before removing the Firestore record. Use the service consoles. The Admin app has no cleanup interface.

A whole pack deletion may temporarily leave a private document marked deleting while the Worker checks the owner's identity. If interrupted, reopen the pack manager and confirm deletion again. Shared files already pending remain for manual review.

Run `node --test scripts/pack-worker.test.mjs` for mocked Worker checks. The storage suite includes cloning tests and requires the isolated Firestore emulator described in [AGENTS.md](AGENTS.md).
