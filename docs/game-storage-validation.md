# Game storage validation

The focused integration harness exercises the actual room/game action modules and
`firestore.rules` against a local Firestore Emulator. It uses existing Firebase and
Vite/esbuild dependencies; no production credentials or new packages are required.
It is not a general unit or browser test suite.

## Donation links

Run `node --test scripts/donation.test.mjs` for HTTPS validation, platform fallback and QR rendering. Run the [Emulator suite](#emulator-commands) for clone independence, rejection of lobby and start-time substitutions, and retention after snapshot or source deletion. Only the saved pack URL belongs in `packSummary.donationUrl` at game start. The platform URL comes from the current build.

With browser testing authorized, check English and Ukrainian results on desktop and mobile as host, contestant and shared-link spectator. Try both links, each alone and neither. Check results with Like hidden, reopen an old game after clearing the pack link, and compare a phone scan with the direct link including query and fragment.

## Pack statistics and live feedback

The same storage entry point runs `scripts/verify-pack-stats.mjs` in a separate namespace on the dedicated Emulator. It checks direct client denials, participant permissions, duplicate or concurrent finishes, private pack visibility, likes across games, recovery cursors and historical preview, interruption and resume. No credentials or live services are needed. Run `npm run test:gameplay` for the pure eligibility and feedback policies and `node scripts/verify-client-performance.mjs` for hook timing and cancellation.

The Emulator cannot establish deployed IAM, Firebase token acceptance or index readiness. Follow the [statistics Worker guide](../pack-stats-worker/README.md) for staging checks. After explicit browser authorization, check English and Ukrainian with a host, two contestants and a spectator on desktop and mobile. Check early versus complete finish, new record versus tie, private packs, likes and retries, late buzzes, rank changes, bulk scoring, refresh and reduced motion.

## Text answers for all players

The single `npm run test:storage` entry point includes real-action/rule checks for
per-question text mode: Unicode limits, replacing answers, 30 simultaneous
contestants, closure races, immutable frozen submissions, role/forgery rejection,
initial reveal followed by automatic answer advancement on judgment,
standard/competitive custom scoring, blank answers,
Skip neutrality, duplicate host requests, recap/history/reversals, media sessions,
round breaks, legacy packs and Finish cleanup. No submitted answer text is retained
in history or recap. `npm run test:gameplay` covers the corresponding pure policies.

For timed submissions, the client reads the room and batches the contestant's
answer and elapsed time. The timing rules recheck the session ID and open phase
at commit, so a concurrent close or question change rejects both writes together.
Untimed submissions, unchanged answers and permission-denied retries use the
room transaction to check the current state.

For release, validate the checked-in Firestore rules, deploy them before the new
frontend only when authorized, and reload older clients before playing text-enabled
packs. No migration, index or ImageKit Worker release is required.

The host's text-answer points column uses optional `textAnswerRound.scoreDeltas`
with each judgment, using the existing room listener without additional reads.
Deploy its updated rules before the frontend when authorized. Older clients
may finish rounds without deltas; after a delta is recorded, subsequent judgments
must preserve it and record their own. Reload host clients for consistent results.
Storage checks cover positive/negative/zero deltas, participant and spectator
reads, refresh persistence, and rejection of forged results.

The same suite covers the random next picker and the host-only timing document,
including simultaneous submissions, identical resends, closure races, and cleanup
on Continue and Finish for both room formats. The client-performance script checks
visibility-triggered timing, refresh, and host-only rendering in bulk results.

Browser acceptance uses the actual editor/game components with isolated local
Emulator identities: host, at least two contestants and a spectator; English and
Ukrainian; desktop and mobile. Check both editor modes and modal focus, text/media
questions, Send/update/error states, the two-second hold and its cancellation,
first-answer Reveal answers gating, automatic subsequent answers, “Nothing”, custom amounts and per-player resets, all
judgments, final reveal/Continue, refresh/reconnect, plus ordinary Buzz and Surprise.
In both assessment modes, send and replace an answer, refresh a contestant and
send again, and refresh the host during review. Verify that only the host sees
the latest duration in both languages, including when bulk answer text is shared.
Verify the selection indicator changes at the official reveal only to a positive
scorer, or stays on the current picker when every award is zero or negative.
Report browser observations separately from deterministic/Emulator results;
production sign-in, external media and physical-device behavior require separate checks.

### Bulk assessment verification

Agent verification on 2026-11-20: lint, production build, 26 gameplay tests,
10 client-performance checks, all **124 storage scenario groups**, and the Git
whitespace check passed with exit code 0. Storage used a dedicated Emulator at
`127.0.0.1:8098` with project `demo-game-storage`. Expected permission-denied
messages came from negative cases; the final run had no failed assertions.
The build retains its existing large-chunk warning. No browser checks or
deployments were performed.

The existing storage entry point also covers bulk draft persistence, signed scores
in both competitive settings, frozen answers, host-only edits, revision conflicts,
duplicate/concurrent reveals, overflow, legacy rooms, all-zero results, and atomic
history/recap for 30 contestants. The client-performance script checks draft/reveal
coordination without a browser. Answer visibility checks cover its enabled default,
refresh persistence, host-only updates, stale revisions, locking after reveal, and
legacy rooms. Non-browser rendering checks verify hidden participant answers,
host access, the waiting placeholder, and the visible fallback for older rounds.

Bulk completion uses up to six existing history events as atomic validation
proofs, each checking at most five players. This keeps all 30 score and profile
checks within Firestore expression/access limits. Legacy bulk rooms retain their
embedded history and additionally write those bounded host-only proof records;
existing sequential legacy rooms do not change. No new collection type or index
is introduced.

Pending browser checklist (requires explicit authorization):

- In English and Ukrainian, enable/disable the option in Form and Table editors;
  save/reload, switch layouts, and confirm sequential assessment remains default.
- As host, review missing and submitted answers; use signed inputs and every
  shortcut, refresh after saves, and reveal directly from a focused input.
- As contestant and spectator, confirm only the waiting message appears during
  review, standings remain unchanged, and reveal shows answers and colored deltas.
- Toggle the checkbox below the review table: it starts checked for each question;
  refresh preserves the setting. With it unchecked, contestants and spectators see
  names and points only after reveal while the host still sees all answers.
- Check desktop/mobile layout, keyboard labels/focus, validation and save errors,
  simultaneous host tabs, Continue, round transitions, and normal sequential mode.

### Agent verification — 2026-11-18

Agent-run checks all exited with code **0**: lint, production build, 22 gameplay
policy tests, 32 server-clock checks, 8 client-performance checks, the complete
**108 storage scenario groups**, and the Git whitespace check. The storage run
used a dedicated Firestore Emulator on `127.0.0.1:8097` with project
`demo-game-storage`, then stopped it. It included all 20 contestants submitting,
replacing, freezing, and receiving exactly one judgment with correct scores/recap.
Expected permission-denied logs came from negative cases; the final run had no
failed assertions. The build retained Vite's existing large-chunk warning.

Copy-ready checks, from the repository root (start a dedicated Emulator first for
the storage command, and replace `8080` with its actual port):

```powershell
npm run lint
npm run build
npm run test:gameplay
node scripts/verify-server-clock.mjs
node scripts/verify-client-performance.mjs
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
npm run test:storage
git -c core.autocrlf=false diff --check
```

The requested GPT-6.1 Sol subagent with Medium reasoning ran browser checks against
the actual GameRoom/PackCreator components and a separate local Emulator on 8098,
using simulated Google identities. English desktop host/three contestants/spectator
sessions covered submission counts/names, replacing answers, refresh recovery,
two-second hold cancellation/completion, separate reveal/judge steps, custom points,
standard Deny, competitive deductions/Skip, blank answers, final reveal/Continue,
turn preservation, ordinary Buzz and Surprise assignment. English/Ukrainian editor
checks covered Form/Table, save/reload, mutual exclusivity and nested help dismissal.
Forty astral Unicode characters saved successfully and 41 disabled Send.

Local image/audio/video question and official-answer fixtures loaded in the browser.
Sending while audio/video played did not pause them; closing answering paused them
before their natural end. Blocked audio autoplay recovered through the existing
Resume control. Offline Send showed failure and retained the draft; restoring the
connection and explicitly retrying saved it. Ukrainian narrow-viewport checks
confirmed a 390 px layout/scroll width and successful submission, but the browser
tool's screenshots scaled inconsistently, so full mobile visual QA remains pending.

The subsequent reveal-flow adjustment was revalidated with lint/build, all 22
gameplay tests and all 108 storage scenario groups (exit 0), plus the Git whitespace
check. A fresh GPT-6.1 Sol Medium browser subagent verified English standard and
Ukrainian competitive sessions: the first answer stays hidden until Reveal answers,
then Accept/Deny/Skip automatically shows the next answer with reset points.
Refresh preserves the visible answer; blanks and final reveal/Continue still work.
The local follow-up report is `.firebase/validation/text-reveal-browser-report.md`.

The question-visibility adjustment passed lint/build and the Git whitespace check
(exit 0). GPT-6.1 Sol Medium browser checks at 1280×720 confirmed that contestants
and spectators retain question text/media until the first Reveal answers, then
lose both throughout review, including after refresh and automatic next answers.
The host retains question content and judging controls. Final official text/image
answers still display; audio/video question nodes unmount for non-host viewers.
Playback-stop timing was not asserted in this run because local autoplay remained
paused. The report is `.firebase/validation/text-review-visibility-report.md`.

The review-layout and closure-timing follow-up passed lint/build and the Git
whitespace check (exit 0). GPT-6.1 Sol Medium browser checks in English and Ukrainian
at the actual 1280×720 viewport confirmed centered contestant/spectator review
cards before reveal, after reveal and after advancing to the next answer. The host
review appears above question content without overlap. End Answering immediately
removes question text/video for contestants and spectators before Reveal answers;
the host retains both. The requested narrow viewport override did not take effect,
so narrow layout remains pending. Report:
`.firebase/validation/text-layout-browser-report.md`.

The adaptive End Answering button passed lint/build and the Git whitespace check
(exit 0). GPT-6.1 Sol Medium desktop browser checks confirmed a short press does
not close answering with missing submissions, while a two-second hold does. UI
submissions from all three contestants switched the host button to Review answers
without closing automatically; one click then entered hidden first-answer review.
The Ukrainian single-click label was also verified. Report:
`.firebase/validation/text-end-button-browser-report.md`.

Remaining manual checks:

- On narrow/mobile layouts, confirm centered review cards, host section ordering,
  and immediate question text/media removal on End Answering before Reveal answers.
- Physical desktop/mobile devices: keyboard, long names, responsive visuals and modal focus.
- Browser media stop-point/replay variants and the editor attachment save/replace/remove lifecycle.
- Production Google sign-in, external ImageKit media and device-specific playback restrictions.
- Actual multi-device background/offline recovery and latency; the browser run used local simulated identities.

## Run

### Playback, buzzer concurrency, and room recovery

The single storage entry point also runs deterministic, non-browser media and
room-recovery checks. Media checks cover short clips, delayed metadata, muted
autoplay fallback, local unmute, interrupted playback, stale promise cleanup,
question/replay pause isolation, stop boundaries, and same-session restoration.
Recovery checks simulate foreground stalls, unchanged rooms, pending writes,
newer live snapshots, coalesced lifecycle events, hidden/offline pages, timeout,
cleanup, and the normal two-probes-per-minute idle budget. The production probe
uses one read-only transaction attempt, independently of the watch listener.

Buzzer checks exercise concurrent opening and collecting submissions, immutable
duplicates, stale races, deadlines, and unauthorized writes. The 30-player
acceptance scenario requires every request to be accepted or legitimately
deadline-closed; it does not seed successful acceptance. A separate seeded
30-player scenario verifies maximum-size history/recap finalization.

Pending physical-device checklist (browser testing requires an explicit request):

- English and Ukrainian; host, contestant, and spectator; Android Chrome,
  the affected older iPhone Chrome, and desktop at mobile/desktop widths.
- Host-start a three-second video with sound, exercise muted fallback and local
  unmute, then repeat with slow loading and video stop points.
- Buzz to pause, finish the question, open the next video, and exercise shared
  replay. New playback starts clean; same-session refresh retains progress.
- Press Buzz concurrently from two contestants; both timely submissions are
  retained and one winner is finalized without a contention error.
- Keep a participant visible while the host advances questions, then test
  screen lock, tab switching, offline/online, and browser back/forward. A missed
  stage recovers at the next freshness probe without page refresh; unchanged
  rooms stay healthy. Capture role, language, viewport, and observed behavior.

These changes require a frontend release only: existing security rules and data
shapes are preserved. No migration, index, Worker deployment, or heartbeat writes
are introduced. Recovery retries and rule-dependent reads can exceed the normal
idle probe budget; it is not a strict billing cap.

### Player score-history query

New rooms have immutable `scoreHistoryVersion: 1`. The existing history writer
classifies `details.isScoreChange` after recap/scoring projection and normalizes
`details.batchIndex`, without extra document writes. The points dialog uses a single
live player/flag/cutoff query with `limit(3)`, ordered by recorded time, batch index,
and document ID descending. There is no candidate scan, pagination, or 80-event cap.
Old games without the marker hide the recent-changes section and start no related
history or reversal listeners; their ordinary manual score editor remains available.

The single storage harness checks write-time classification, cutoff boundaries,
server timestamps, live replacement, snapshot cleanup/retry, four-event batch order,
immutable/required room markers, typed metadata rules, old-room compatibility,
host-only history access, and retained reversal-conflict tracking. Existing scoring,
recap, reversal, and idempotency checks remain in the same entry point.

Deploy the updated rules and composite index before the frontend, only when
explicitly authorized. Use `firebase deploy --only firestore:rules,firestore:indexes`,
confirm the index is ready, then release the frontend. Older clients must reload
before creating or writing history in marked games. No migration is performed.
Emulator checks validate rules but do not verify production index readiness.

Pending browser checklist (agent execution requires an explicit request): host,
English/Ukrainian, desktop/mobile; new games show at most three recent changes and
live replacements; old games hide the section but allow manual editing; retry keeps
the cutoff; selected reversals/conflicts and Cancel/Escape behavior remain correct.

### Emulator commands

Install the repository dependencies. Start a **dedicated** Firestore Emulator with
Java and the Firebase CLI installed:

```sh
firebase emulators:start --only firestore --project demo-game-storage
```

In a second terminal, run from the repository root (use the port printed by the emulator):

```powershell
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
node scripts/verify-game-storage.mjs
```

Or in a POSIX shell:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/verify-game-storage.mjs
```

The script requires a loopback endpoint and hardcodes the `demo-game-storage` project.
It loads this checkout's rules into that emulator project, creates a unique fixture
namespace per run, and writes temporary bundles under ignored `.firebase/validation`.
Do not run it against an emulator shared with other active tests: rule loading affects
the whole emulator project. Fixture data is disposable and can be discarded by stopping
the dedicated emulator without exporting it. Permission-denied log messages are
expected for negative cases; a failed assertion gives a nonzero exit code.

On Windows, Java may fail to initialize its local socket when its temporary path is
unsuitable. Point `jdk.net.unixdomain.tmpdir` and `java.io.tmpdir` at a short, writable
directory when starting Java. This validation used the standalone Firestore Emulator
1.19.8 with Java 17 and localhost port 8089; the portable tools stayed under ignored
`.firebase/validation`, without modifying project dependencies or global installations.

## Clock scheduling verification

Run the deterministic, non-browser clock checks independently of the Emulator:

```powershell
node scripts/verify-server-clock.mjs
npm run lint
npm run build
git -c core.autocrlf=false diff --check
```

The script exercises the production clock controller with fake time and transport:
three-sample estimation, request coalescing, the five-minute freshness boundary,
foreground/online recovery, 30-second failure cooldown, clock adjustments, sample
ownership, and cancellation during pending writes/reads or identity changes.
Its healthy one-hour simulation asserts 12 calibrations (36 reads and 36 writes)
per client in `[0, 60 minutes)`, despite frequent question/board requests. These are
deterministic operation counts, not a production billing measurement. Failures,
remounts, and clock changes can require additional operations. No production
telemetry writes are added; development diagnostics include only lifecycle events,
trigger reasons, and attempted operation counts.

Also run the single storage entry point above as a gameplay regression check.
Clock scheduling changes need no Firestore rules, data migration, or Worker release.

### Clock browser checklist (pending)

Agent browser execution requires an explicit browser-testing request. Use a host,
two contestants, and spectator; English/Ukrainian; desktop/mobile. Record roles,
language, viewport/device, steps, observed timing, and clock request counts.

1. Compare ordinary/competitive buzzing, wrong-answer reopening, late arrivals,
   and refresh during collection; ensure reaction origins and grace do not restart.
2. Compare wheel animation and exactly-once completion after refresh/reconnect.
3. Exercise long board pauses, round breaks, brief/long tab switches, screen lock,
   and offline/online recovery, including Safari. Fresh calibrations should be reused;
   stale sessions should perform one due batch when visible and online again.
4. Verify host/contestant/spectator timing and informational syncing/stale/slow
   warnings. No new buzzing/loading gate should appear while recalibrating.
5. Verify lobby, finished, and shared-results pages initiate no clock requests;
   already submitted operations may complete. Compare live-game request counts
   before/after and confirm each completed calibration uses three samples.

## Covered cases

The same entry point runs `verify-score-edits.mjs`, covering real score-event
classification, safe integer validation, no-op drafts, gameplay award reversal,
unchanged answer statistics and turn, positive/negative corrections, reversal
chains, stable retry IDs, multiple reversals, sequential recap entries, zero-net
batches, concurrent edits/reversals, sparse history beyond the newest 50 events,
legacy embedded history, and unauthorized/finished-game rejection. New-format
score saves atomically write a `lastScoreEdit` room marker and linked immutable
history events; recap rules validate each intermediate score against the batch.
Deploy updated Firestore rules with the frontend only when authorized. No indexes
or migration are required.

### Host score dialog browser checklist (pending)

Browser checks require an explicit user request for agent execution. Use host,
contestant, and spectator sessions in English and Ukrainian, at desktop and mobile
widths:

1. Open Edit points from the host's contestant tile; verify other roles have no
   editor action. Check integer entry, negative totals, and both 100-point buttons.
2. Stage several reversals and a manual edit. Cancel using the button, Close,
   Escape, and the backdrop in separate attempts; verify no score/history writes.
3. Save and verify one linked history entry per reversal, an optional manual
   adjustment, correct recap progression, and unchanged answer statistics/turn.
   Reopen, verify disabled already-reversed actions, then reverse a reversal.
4. Change scores from another host session during editing; verify the pending
   net adjustment follows the latest score. Reverse the same entry elsewhere;
   verify the stale save is rejected without partial writes.
5. Simulate a save failure and retry; verify edits remain and commit only once.
   During saving, verify editing and dismissal are disabled. Check focus trapping,
   initial Cancel focus, restored focus, scrolling, and mobile negative input.

The same entry point runs `verify-media-stops.mjs`, including non-browser
playback-event checks from `verify-media-playback.mjs`. These cover timestamp parsing,
ordering/bounds/the five-stop limit, replacement pruning, frozen metadata,
host-only start/release, concurrent/duplicate continuation, stale sessions,
reveal/board/question/finish resets, and legacy/no-stop media compatibility.
Plain event targets and a controlled timer exercise the actual playback policy:
boundary clamping without seek loops, released stops for slower clients, seek/speed
blocking, buzz pause and refresh, autoplay failure, foreground correction,
per-client completion, unrestricted previews, and cleanup. No browser is launched;
these checks do not verify browser-specific native media behavior.

Question-media replay checks cover enabled/disabled/missing preferences saved on
question media and frozen at start, participant/spectator reads, source edits after
start, and rejected non-owner pack/frozen-snapshot writes. There is no game-wide
preference or host setter. Legacy games and concurrent shared replays are covered;
replay creates one fresh session and resets stop permissions. Non-browser playback
checks exercise first-playback locking with and without stops, completion recovery,
and fresh-session resets. Disabled participant controls are checked before and after
completion, against local/native replay and seeking attempts, across refresh, and
through a fresh host-authorized playback. Unrestricted previews remain unaffected.

### Question-media replay browser checklist (pending)

Use host, contestant, and spectator sessions in English and Ukrainian at desktop
and mobile widths. Browser checks require an explicit user request for agent execution.

1. In Form and Table editors, attach audio/video to a question. Confirm the media
   checkbox defaults to checked, can be changed independently per question, and
   survives Save/reopen, mode switching, and audio/video replacement. Removing and
   attaching anew should restore the default. Images and answer-media panels must
   have no checkbox; their previews stay unrestricted.
2. Open the question-mark help in both editors, including the Table question dialog.
   Check focus containment/restoration, Escape closing only the help, backdrop/icon
   dismissal, sticky title/close icon, and mobile scrolling. The example follows
   the intro, before the detailed cases; no footer Close button is present.
3. Start a game with checked, unchecked, and older/missing-value media. The host
   must have no checkbox/help control and should see the host-control notice
   only when unchecked. Later source-pack edits must not alter the active game.
4. With checked ordinary media, participant controls unlock only after their full
   playback. When unchecked, controls must stay locked before, during, and after
   playback, both with and without stops. Confirm participant/spectator play/pause,
   replay and seeking cannot unlock after completion or refresh; volume and limited
   recovery Resume remain available. Shared host replay must still play from zero.
5. Verify shared host Start/Replay resets everyone from zero. With stops, only
   Start/Continue appears during first playback, Continue is visibly disabled until
   the host reaches the boundary. When the mode is unchecked, shared Replay after
   completion resets stop releases and host question timelines stay read-only with
   no local playback buttons/native video controls. When checked, shared Replay is
   hidden and the host gets regular local Play/Pause, seeking, and video controls
   beneath the media after their first full playback. Confirm local replay does not
   restart participant playback. Check local recovery Resume after interruption.
6. Refresh during initial playback and after completion, join as a new spectator,
   and reveal audio/video answers. Verify documented recovery and unchanged answer
   controls, image display, and pack previews under both saved settings.

### Stop-point browser checklist (pending)

Agent execution requires a separate explicit browser-testing request. Use disposable
packs and host, two contestants, and spectator roles. Repeat audio/video with one
and five stops in English/Ukrainian at desktop and mobile widths; record roles,
language, viewport/device, steps, and observed behavior.

1. In Form and Table editors, add/edit/remove stops, test seconds and `mm:ss`
   fractions, duplicate/out-of-order/zero/end timestamps, and the five-stop cap.
   Check the new-input time placeholder, Cancel/Escape dismissal, ignored backdrop
   clicks, focus containment/restoration, Save/reopen, and
   unrestricted marked previews. Answer media and images must have no stop editor.
2. Replace with shorter/longer media and an image, remove the attachment, and
   simulate metadata/upload/save errors. Check pruning notices, retained valid
   times, original-media recovery, and frozen content after source edits.
3. Start from the host, check every boundary and disabled seeking/speed controls,
   and release each stop. A delayed client must cross already-released stops
   without jumping forward. Try double-clicking Continue and reconnecting.
4. Test autoplay rejection and limited Resume, accepted buzz pause, release while
   locally paused, refresh before/during/at a stop and after completion, and a new
   spectator joining mid-question. Check saved position and independent completion.
5. Try pointer/touch/keyboard/native seek paths, buffering, background/foreground,
   and browser media interruptions. Confirm the next boundary remains enforced.
6. Finish playback, then seek backward/forward and replay without active stops.
   Reveal early, return to the board, change questions, and finish the game; gated
   playback must stop and old permissions must not apply to the next session.

Release the frontend and Firestore rules together when deployment is explicitly
authorized, and reload clients before stop-point games. The feature adds no Worker
API change, new dependency, migration, or index.

The buzzer checks also cover collection-time input, one-second local grace boundaries,
winner/cancellation interruption, refresh timing, personal penalties, explicit submission
outcomes, delayed acknowledgments after resolution, deadline rejection without state changes,
and recovery that preserves genuine write/read failures. These non-browser checks run only
through `scripts/verify-game-storage.mjs`, including the actual action modules and checked-in rules.

Browser verification for the existing v1 Buzz flow uses this checklist, requiring an explicit
browser-testing request for agent execution. Use a host and two contestants; record the
language, device/viewport, steps, and observed behavior:

- Open a question; after one contestant presses, confirm the other can still use Buzz or
  Space before collection closes, and a later-arriving faster reaction can win.
- Delay question/race delivery to one contestant until less than one second remains.
  Confirm local input lasts one second from activation unless a winner is announced first;
  a press committed after the deadline shows neutral too-late/ended feedback.
- Refresh during collection/grace, check competitive penalties and wrong-answer reopening,
  and confirm neither refresh nor repeated snapshots restart existing timing.
- Test offline/reconnect and failed submissions: show error feedback only for genuine
  failures, clear it when the press is confirmed, and offer retry only while collection permits it.
- Compare button and Space, including repeated Space and editable fields; check received/waiting,
  accepted-loser and tie feedback in English/Ukrainian at desktop/mobile widths.

Local browser verification on 2026-10-06 used the production active-question component
and buzzer hook in an isolated Emulator-backed harness, with host/two contestant roles,
English/Ukrainian, 1440×900 desktop and 390×844 mobile viewports. Collection-time mouse/Space
presses, delayed unlock/grace expiration, neutral deadline rejection, winner interruption,
penalty persistence through refresh, offline/reconnect, and listener retry exhaustion passed.
Snapshot delay and listener failures were injected by the harness. The checks found and fixed
stale submission-map contention, repeated input after a confirmed deadline rejection, and
stale collection status after winner announcement. This does not verify production sign-in
or physical-device browser behavior.

The same entry point includes `scripts/verify-pack-rounds.mjs`; do not run it as a
separate suite. Round checks cover legacy normalization, one/two/three-round starts,
invalid or empty rounds, duplicate IDs, frozen content, current-round selection,
negative-score carryover, spectator/reconnect state, repeated/concurrent transitions,
cumulative streaks/category statistics, skipped questions, pending surprise awards,
final-result gating, early finish, and snapshot cleanup. Worker fixtures use mocked
HTTP responses to check nested/legacy media authorization without external services.

New pack content uses `rounds: [{ id, categories }]`; legacy `categories` is one round.
Newly started rooms store `currentRoundIndex`, `roundCount`, and
`currentRoundQuestionIds`; question states remain game-wide. `round_break` persists
the intermediate screen. Host advancement validates the expected index transactionally,
preserves scores/turn/recap, and appends one start event. Rules protect advancement and
current-round question selection. Host actions validate completion; rules do not
independently adjudicate every question or score.

Breaks retain the frozen snapshot. Finishing during a break atomically finalizes
recap/profile achievements and deletes the snapshot. Coordinate rules, frontend,
and ImageKit Worker releases: deploy the compatible Worker and rules first, then
the frontend, and reload older clients. No migration or new indexes are needed.
No deployment is part of validation. Browser/UI checks remain pending as described
in the [gameplay reference](gameplay-reference.md#pack-rounds-and-intermediate-standings).

- Compact new-room creation and atomic invitation reservation.
- Host-only history reads, including player, spectator and unrelated-admin denials.
- Embedded-field reintroduction, storage-version downgrade and spectator-write denials.
- Concurrent starts: exactly one snapshot of the latest saved pack and one start event.
- Shared snapshot reads; unchanged content after source edits; mutation, early deletion,
  reference replacement and finish-without-deletion denials.
- Forged/standalone snapshot creation rejected without partially starting a game.
- Surprise selection transactions using the separated pack.
- Player accepted/late buzz events without history read permission; forged events denied.
- Player surprise-table and wheel events with matching action state.
- Host score changes, cursor pagination, event update/delete denials and RPS completion.
- Concurrent/repeated finish: one final event, snapshot deletion and retained results.
- Missing, invalid or newly private source packs leave the lobby unchanged.
- Legacy embedded-pack/history compatibility.

## Recap and profile achievement checks

The same command also runs `scripts/verify-game-recap.mjs`. New rooms opt into
`recapVersion: 1`; older v2 and legacy rooms are not migrated. Recap data lives in
`rooms/{gameId}/recap/summary` and `recapScores/{eventId}`. Private history remains
host-only. Summary and score projections use the room's existing authenticated
read policy. Question/answer text and media are not copied into recap storage.

Finishing freezes the summary, writes awarded players' immutable
`users/{playerId}/gameAchievements/{gameId}` records, and deletes the frozen pack in
one transaction. Each profile record stores award IDs/values/details, the stable
game ID, invitation code, and a server completion timestamp. Only the profile owner
and administrators can read those profile records. No profile controls or backfill
are included.

`updateRoomInTransaction` is now asynchronous: always await it, before any other
writes when the action can project recap data. It may read the summary and frozen
pack for category/point metadata before issuing writes. Start/finalize perform their
own reads before writes and have no additional projection reads for their events.

Additional coverage includes achievement ties/thresholds, duplicate names, early
attempt deduplication, buzz-round resets, penalties, repeat-safe judgments and
manual adjustments, actual wheel scoring, 20 offline award
recipients, finalization rollback and concurrency, immutable records, unauthorized
access, and results surviving source/snapshot deletion and invitation-code reuse.

## Release verification

### Item 03: wheel recovery and quiz transitions

The combined entry point also runs `scripts/verify-wheel.mjs`; do not run it separately.
New scenarios use only current-format rooms (`dataVersion: 2`, `recapVersion: 1`,
`buzzerPolicyVersion: 1`). Existing legacy scenarios remain unchanged.

Coverage includes concurrent starts, server rejection of early host/player completion,
immutable spin fields, a fresh-client recovery race, duplicate completion, concurrent
manual adjustments (including retrying batches whose first event was a no-op), positive/negative awards, stale Continue/completion calls, pending
award finish rejection, missing-recap rollback, and transaction-derived quiz scores.
Fixture-only owner writes move the spin clock past its deadline for recovery cases;
authenticated early-write denials still exercise the deployed-rule boundary.

User-run browser checks: host, player, and spectator; English/Ukrainian; desktop/mobile.
Start a spin and confirm the result label stays hidden and the score stays unchanged
until the wheel settles. Refresh during and after the spin, delay delivery, background
and restore a tab, disconnect the initiator, and race two host tabs with the player.
Confirm one award/history/recap entry, recovery without rerolling, visible retry feedback,
and no Continue/Finish before the award commits. Check normal/table scoring and manual
adjustments as regressions. Browser verification remains pending; the user-run
Emulator results below do not verify animation or responsive presentation.

Release the updated rules and frontend together only when authorized, and have clients
reload. This change does not migrate older rooms or recover pre-update spins.

User-reported verification on 2026-09-20: the combined harness passed all **39 scenario
groups**, including all five new wheel/quiz groups, with **exit code 0**. Namespace:
`storage-check-1789917747731`. Expected permission-denied messages accompanied negative
cases. This is the user's Emulator run, not an agent-run check. Agent-run lint/build
passed; browser checks remain pending and nothing was deployed.

Earlier failed runs led to updated buzzer fixtures for the expected-question Continue
contract, reduced repeated rule validation, and bounded retries when a fresh server
read confirms a concurrent room change. The successful run above supersedes those
failed validation attempts.

Run `npm run lint` and `npm run build`. Check the host/player/spectator experience with
isolated data: lobby/start, refresh and late spectator entry, ordinary and surprise
questions, history loading/older pages, judging, score editing, and final results after
snapshot deletion. Confirm the room payload itself has no `history` or `pack` fields.

Deploy the rules and frontend as one coordinated release only when authorized. Old
clients must reload to create new rooms. Existing rooms are not migrated and still
expose their embedded history; full pack answers remain shared. No new indexes or
TTL configuration are needed. Abandoned-game cleanup and external media retention
remain deferred.

## Verified on 2026-09-18

- ESLint and production build passed (Vite reports its existing large-chunk warning).
- All 15 Emulator scenario groups passed, including real concurrent start/finish writes.
- An isolated browser harness using the real game components and Emulator data verified
  the host's 50 + 25 history pages, ordinary player buzz/judgment/reveal, surprise selection
  and player wheel scoring, spectator entry/refresh, and final standings for all three
  roles after finishing. Player and spectator refreshes retained the final 300-point score.
- These browser checks used simulated Google identities. Production Google sign-in,
  Firebase Hosting links and external media integrations were not exercised. Nothing
  was deployed.

### Item 23 verification (2026-09-18)

- ESLint and production build passed; the existing Vite large-chunk warning remains.
- All 22 Emulator scenario groups passed, retaining the original 15 storage checks.
  The 20-player finalization case passed the actual rules access-call limits.
- An isolated browser fixture verified English desktop and Ukrainian 390px layouts,
  the avatar to the trophy's right, long names, tied recipients, and score progression.
- The actual host/player components completed question selection, player buzz,
  correct judgment, answer reveal, game finish, and player refresh. Direct authenticated
  reads confirmed two earned profile awards, the invitation code, and completion date.
- These were Emulator identities, not production Google sign-in. Production Hosting
  links and external media playback/storage were not exercised. No deployment occurred.

### Scope update: achievements and performance only

The question-review section has been removed together with its snapshot writes,
loading/pagination, media rendering, translations, and Firestore access rules.
Player achievements, profile persistence, and performance recap remain supported.
Previously stored review documents are not migrated or deleted; the application no
longer reads or writes them, and the updated rules provide no client access.

After this removal, ESLint, the production build, and all 22 Emulator scenario
groups passed again. The existing Vite large-chunk warning remains. No deployment
or production-data cleanup was performed.

## Buzzer policy v2

Run the full isolated storage command above. Direct Buzz cases cover host-only lobby settings in both modes, Standard timing without early penalties, invalid increments, strict timeout, stale races, early resolution, background statistics and simultaneous writes from 2, 10 and 30 clients. Review every outcome and the printed local latency figures. Emulator latency is not a production estimate.

Run `node scripts/verify-client-performance.mjs` for local reaction timing. With explicit browser authorization, check English and Ukrainian on mobile and desktop. Test both lobby roles, switching scoring modes without losing custom settings, Save and Cancel, keyboard focus, touch and Space, zero lock, penalties, wrong answers, refresh, disconnect and the resulting history and awards.

## Buzzer policy v1

The same command also runs `scripts/verify-buzzer.mjs` against the checked-in rules and real action modules. New rooms use v2. The v1 fixtures set the older marker with the isolated seed identity before starting. The original storage/recap fixtures explicitly remove that marker using the isolated seed identity, preserving compatibility coverage for rooms created before this policy.

The buzzer checks cover local-clock restoration, server-stamped opening, reordered arrivals, fixed penalties, immutable/idempotent submissions, strict deadline rejection, duplicate host finalization, exact ties, host-only history, wrong-answer reopening, cancellation, surprise exclusion, forged writes, and recap integration. Twenty clients submit concurrently against the real two-second window; contention can legitimately exclude late commits. A separate seeded 20-accepted-attempt fixture verifies maximum-size atomic finalization and rule access limits, without claiming that every contended request must arrive within two seconds.

Validation on 2026-09-19: all 34 scenario groups passed, along with ESLint and production build (existing Vite large-chunk warning). Browser checks used the actual game components, simulated Google identities, isolated Emulator data, and a test-only 1.5-second submission delay. English/Ukrainian mobile-width sessions and desktop controls covered refresh, early Space, collection, winner/judging/history, host-reconnect resolution with a fresh answer timer, and immediate pause of a silent local audio fixture. Separate loopback endpoints avoided sharing one browser HTTP connection pool among simulated clients. Production sign-in, deployed routing, external media, and physical multi-device latency were not exercised.

Release the rules and frontend together when deployment is authorized. Existing rooms are not migrated. No new indexes, Functions, or Worker deployment are required. Device reaction durations and host ranking are intentionally trusted; Firestore commits determine acceptance deadlines. A connected host app is required to finalize after the deadline.

## Predefined pack themes

Pack authors choose Default, Halloween, or Musical Matcha after Prize in the editor. Board and question previews use the draft theme; the editor and pack listings retain their normal appearance. Halloween customizes room colors, decorative text, question backgrounds, and contestant avatars. It does not change gameplay rules.

Room creation snapshots the saved pack theme in an immutable room themeId. Starting still freezes the latest question content, but source theme edits never change an existing room. Shared results retain the room theme after snapshot deletion. Existing packs and rooms default to the original appearance without migration. The Halloween pool uses all 15 avatars and Musical Matcha all 13 before balanced reuse; rejoining players retain their avatars and rooms still support 30 contestants plus the crowned host.

Validate with npm run lint, npm run build, and the single scripts/verify-game-storage.mjs entry point against a dedicated local Firestore Emulator. Publish the updated Firestore rules and frontend together only when deployment is explicitly authorized. No Worker release, indexes, or migration is needed.

Pending browser checklist: English/Ukrainian; desktop/mobile; host, contestant, spectator; Default/Halloween/Musical Matcha previews, lobby, category introductions, board, ordinary/surprise questions, answer reveal, wheel/table, prize, dialogs, RPS, round breaks, and shared results. Check reduced motion, keyboard focus, long headings, and returning to unthemed screens.

Musical Matcha uses dark green surfaces, soft rose accents, matcha highlights, musical-note ordinary backgrounds, musical surprise emoji, and a cycling pool of 13 creatures on the hidden table. Its Ukrainian Buzz label is “Тиць” and table title is “Приховані створіння”. This is presentation-only; scoring, turn behavior, timers, and room theme locking are unchanged. See the [completed Musical Matcha theme brief](pack-theme-music.md).

Theme validation covers Halloween, Musical Matcha, Cosmic Voyage, Movie Premiere, Winter Lodge, and Neon Arcade: balanced/rejoining avatars, concurrent joins, pack persistence, immutable room themes, source edits, retained results after finish, and legacy fallback.

## Text-answer presentation order

The storage harness checks host-only ordering before reveal, immutable presented
rows, roster integrity, stale actions, concurrent reorder/judgment, and persisted
order in standard/competitive and legacy/new-format rooms. Deploy validated rules
before the frontend when authorized; reload host clients. No migration, index,
or Worker release is required.

Pending browser checklist: English/Ukrainian, desktop/mobile, host/contestant/
spectator; move the first and last pending rows, reveal then reorder the remainder,
judge through completion, refresh, and verify keyboard focus follows the moved
player. Check boundary controls, saving/error feedback, and unchanged current
answer and points while reordering. Browser verification requires an explicit request.

Agent verification (2026-11-19, answer ordering): lint, production build, all 25
gameplay tests, and Git whitespace checks passed (exit 0). Vite retains its
large-chunk warning. Two full storage runs against the dedicated demo-game-storage
Emulator on 127.0.0.1:8098 passed all four new ordering scenario groups, then
failed (exit 1) in the existing 20-player simultaneous-submission test with
FAILED_PRECONDITION: stored version does not match required base version
(first text-player-02, then text-player-06). The full suite remains unverified;
permission-denied logs in negative cases were expected. Browser checks remain
pending. This Windows JVM required a process-local JAVA_TOOL_OPTIONS override
`-Djdk.net.unixdomain.tmpdir=C:/_Git/team-quiz/.firebase/no-unix-sockets`
(an absent path) to fall back to TCP loopback during Emulator startup.
