# Cortex Rush: game modes and gameplay reference

Last checked against repository code: 2026-09-17.

## Scope

This document captures the current gameplay baseline for manual and AI-assisted changes. Read [App overview](app-overview.md) for product context and the change-review process. Rules describe the implemented UI workflow, with implementation limitations called out separately. Verification for this document was source-based; no live multiplayer session was run.

For dark-themed selection and timing diagrams, see [How the Buzz winner is determined](buzzer-winner-selection.md), including a User A / User B example.

## 1. Modes and optional mechanics

There is one host-led category-board game, with an optional competitive setting. Surprise questions are a question type within that game. Rock-paper-scissors (RPS) is a side activity or a final tie-breaker.

| Feature | Selected where | Effect |
| --- | --- | --- |
| Standard play | Default for a new room | Correct ordinary answers earn their question value; incorrect ordinary answers cost no points. |
| True Competitive Mode | Host toggle in the lobby; default off | Incorrect ordinary answers lose their question value. Clicking the buzzer before unlock adds a personal delay. |
| Surprise question | Pack editor, per question | One selected contestant answers; a signed random/hidden value determines their score change after judging. |
| Text answers for all players | Pack editor, per question; off by default | Every contestant can send/update a short answer; the host freezes, reveals and judges each separately. Mutually exclusive with Surprise. |
| Surprise wheel or hidden table | Pack editor, per pack | Chooses how surprise points are selected. Missing or invalid settings default to wheel. |
| Host RPS | Host tool between questions | Two selected room members (including the host if selected) play an independent RPS match. It does not automatically change quiz points or the question-selection turn. |
| Final RPS tie-breaker | Completed board with tied top scores | Determines a champion among the highest-scoring contestants without changing quiz scores. |

Competitive mode does not replace surprise scoring with the ordinary right/wrong scoring rule.

## 2. Lobby and starting play

Before creating a room, the host can use **Preview themes** on any owned/public
pack tile in Create Game. This shows the pack name, author, counts, and theme names
grouped by round, without question/answer content or media. Previewing does not
create a room or select a pack for play.

1. The host creates a room from an owned or public pack once the profile loads. The host entry and creation history automatically use the saved username, falling back to the Google display name, email prefix or localized Host label. New lobbies store pack display metadata. Scores begin at zero and the host has a crown avatar.
2. Contestants join using the six-digit code or join link. Names are limited to 18 characters. A saved profile username prefills the editable nickname. Otherwise the Google display name or email prefix is used. Profile edits do not rename existing room entries or historical records. New contestants receive an unused animal avatar and returning participants can retain their avatar and score.
3. The lobby allows 20 contestants plus one host. A contestant can explicitly leave the lobby, removing their entry.
4. Only the host can change competitive mode, and only while the room remains in the lobby.
5. The start control requires at least one contestant. For new rooms, starting freezes the latest saved pack in a separate immutable version and initializes its questions as `available`. A missing, inaccessible or invalid pack leaves the room in the lobby. A random non-host contestant receives the first selection turn.
6. The host advances through category previews in pack order, then opens the board. New arrivals once play/preview has begun spectate instead of joining the scoring roster.

Room lifecycle:

`lobby -> category_preview -> playing -> finished`

Explicitly finishing a new-format game atomically deletes its frozen pack and retains standings/champion data for results links. Completing the board or leaving the page alone does not delete it.

The implementation can go directly from lobby to playing if there are no categories. During `playing`, the board, active question, answer reveal, and tie-breaker are substates rather than separate room statuses.

## 3. Board and selection turns

The board displays categories and question values. Used questions remain consumed and cannot be selected again through the normal UI. Surprise questions use their configured display value; that value does not determine the eventual surprise score.

The contestant identified by `currentTurn` can click an available tile to pulse it as a suggestion. This does not open the question. Only the host opens questions, and the host is not technically restricted to the suggested tile.

While the host's question selection is saving, the selected tile shows a loading
indicator centered in place of its points, and all question tiles and the board's early-finish control are disabled.
Surprise contestant selection also blocks repeat submissions while saving. A failed
selection shows an inline error and restores the controls so the host can retry.

Selection turns follow these rules:

| Event | Next selection turn |
| --- | --- |
| Game start | Random contestant |
| Correct ordinary answer | Contestant who answered correctly |
| Incorrect ordinary answer | Unchanged |
| Text-answer question completed | Random contestant who earned positive points on the question. Unchanged if nobody earned positive points. |
| Skip/reveal without awarding points | Unchanged |
| Judged surprise answer, correct or incorrect | Assigned surprise answerer |
| Host RPS completion | Unchanged |

Selection priority does not restrict who may buzz on an ordinary question.

During play, contestants see their own leaderboard tile with a muted slate highlight and a subtle neutral outline around their avatar on desktop and mobile. The blue current-turn highlight takes priority over the tile background; buzz timing temporarily replaces the outlined avatar as usual. Hosts and spectators do not receive a personal tile highlight.

## 4. Ordinary question sequence

### Opening and buzzing

New rooms use buzzer policy v1. Opening an ordinary question creates a race with a server-stamped opening time and a two-second unlock delay. Eligible contestants use the button or Space; the host, spectators, and contestants already judged incorrect on this question cannot buzz.

The Buzz button accepts clicks and taps while preventing touch scrolling, swiping, and text selection that begin on its surface. Touch scrolling outside the button and keyboard buzzing remain available.

All themes keep Buzz visually muted during the opening lock, even when competitive mode listens for early presses. Once a player sees Buzz become ready, a backward clock correction cannot turn a press into an early penalty for that same race and personal unlock time. A newly received penalty still applies, and Firestore still enforces the opening time and collection deadline.

Each client measures reaction time from its own enabled-button render using a monotonic clock. The first submission committed by Firestore opens a **two-second collection window**. Eligible contestants can still press the button or Space while collection is open. A client whose button becomes active late retains a **one-second local grace period** from that enabled render, even if collection has closed locally. The grace ends immediately on winner announcement, cancellation, reveal, question change, loss of eligibility, or an accepted personal submission. Offline and pending submissions disable input. Local grace does not extend the server deadline: a submission must still commit strictly before it. Collection does not announce a provisional winner.

After the deadline, the host client transaction selects the lowest reported reaction time. Exact ties use server acceptance time, then stable player ID. For example, a reported 0.5-second reaction beats a 1-second reaction even if the faster player's request arrives later, provided both commit within the window. The winner, private history, and recap counts commit together. If the host disconnects, submissions still close at the original deadline; resolution resumes when the host reconnects. Reveal, question change, and explicit finish cancel unresolved races.

A losing accepted press never queues another answerer or affects scores. Reaction gaps of at most 3.5 seconds receive a personal notice for 3.5 seconds and the existing scoreboard indicator during the visual answer window. Exact ties receive tie-break feedback and do not qualify as a positive closest-late achievement. Every accepted submission counts once per race in the recap. Requests outside the collection deadline receive neutral too-late feedback and cannot change the result or recap; they have no accepted reaction comparison. A race that has already ended receives neutral ended feedback. Genuine save/synchronization failures remain errors, with retry guidance only while server collection is still possible.

Refresh restores the original reaction origin and remaining local grace from browser storage and promptly enables the button if collection remains open. Without stored timing on a resumed question, the shared personal unlock time is the fallback for both reaction and grace; refreshing does not grant another second. Repeated snapshots and clock synchronization do not restart the local monotonic timing. A wrong answer starts a fresh race and local reaction origin immediately, retaining any unexpired personal penalty.

Firestore enforces submission ownership, eligibility, recorded penalties, and server commit deadlines. Browser reaction measurements, reporting of early presses, and the host's ranking implementation remain trusted; this is not a tamper-resistant measurement of human reaction speed. Network delay and opening-transition retries can cause a press to miss the deadline. The collection window lasts two seconds; displaying the result can take longer. The status beneath Buzz distinguishes readiness, collection with input still available, submission pending, a received press awaiting resolution, a closed window, and genuine failures. Connection/clock warnings remain secondary; clock estimates guide availability and feedback but do not rank reactions or authorize expired submissions.

Clock calibration uses three server-timestamp samples and reuses a successful result for five minutes. Hosts, contestants, and spectators synchronize during category previews, play, and round breaks while visible and online. Question changes, board returns, and brief tab switches reuse a fresh result; a stale result or detected wall-clock change requests a new calibration. Hidden/offline pages, lobbies, and results do not initiate clock requests. Failed calibration retains the previous offset and retries after 30 seconds while eligible. Existing syncing, stale-clock, and slow-connection warnings remain informational. Calibration never resets the local reaction origin or grace, changes reaction ranking, or extends server acceptance deadlines.

A failed buzzer listener uses the room recovery controller: retryable failures have up to five retries with 1, 2, 4, 8, and 16 second delays, and foreground/online events can restart exhausted recovery. Permission and invalid-request failures require explicit reconnect. Buzzing stays disabled while synchronization is failed or awaiting confirmation; only server-confirmed race state can restore it. Reconnect from the room banner or buzzer feedback restarts both subscriptions for that room/user. Leaving the screen or changing rooms cancels pending retries. The buzzer does not perform periodic idle probes; independent reads happen during recovery and stale foreground resume. The room retains its existing idle freshness probes.

Buzzer unlock, penalty, collection-close, and local-grace displays update at deadlines rather than every 50 ms. Input also rechecks the current clocks when pressed. The visual answer countdown updates only its own component, stops ticking at zero/reveal, and resumes from the shared timestamp after visibility changes. Scoring, reaction origins, server acceptance deadlines, and host judging are unchanged.

Each submission atomically updates only that contestant's entry, preserving simultaneous presses from other contestants. If two requests both try to open collection, the loser retries its own entry against the original server-established deadline, with at most three confirmed-contention retries and the original reaction measurement and operation ID. A confirmed closed-window, ended-race, or ineligible outcome disables further presses even if the local listener still shows an older open race.

Rooms without the policy marker retain the previous first-successful-transaction winner and client-timestamp late feedback. Existing rooms are not migrated.

### Answer timer and judging

A ten-second countdown starts from the server timestamp of winner finalization in policy-v1 rooms (the winning click timestamp in older rooms). It is a visual timer: reaching zero does not automatically mark an answer wrong, deduct points, reveal the answer, or select another contestant. The host judges the answer.

| Host decision | Standard play | True Competitive Mode | Shared outcome |
| --- | --- | --- | --- |
| Correct | Add question value | Add question value | Reveal answer, mark question done, give answerer next selection turn. |
| Incorrect | No score change | Subtract question value | Clear active buzz and attempts, exclude that contestant from this question, allow other eligible contestants to buzz. |
| Skip/reveal | No new score change | No new score change | Reveal answer, mark question done, preserve selection turn. Earlier penalties remain. |

An incorrect answer does not consume the question or reveal its solution. Reopening buzzing after an incorrect answer does not start another shared two-second opening delay. If nobody can or wants to answer, the host can skip/reveal; there is no automatic all-players-failed transition.

The host can see answer content before public reveal. Players and spectators see it when revealed. The host explicitly continues back to the board after the reveal; the app does not immediately dismiss a correct answer.

### Competitive early-buzz penalty

In True Competitive Mode, clicking the buzz button before it unlocks sets that contestant's personal unlock to the shared unlock time plus 2.5 seconds. For example, if a question opens at time 0, normal unlock is time 2.0 seconds and the penalized contestant unlocks at time 4.5 seconds. The penalty is not measured from the premature click and does not deduct points.

In policy-v1 rooms, both button and Space follow this rule. The first early report persists one penalty in shared race state, surviving refresh and device changes. Repeated presses during the penalty do not extend it or add recap counts. During collection, contestants who have reached their personal unlock may submit; those still locked cannot press or receive another early penalty. Presses during answering or reveal are ignored. Auto-repeat and Space inside editable controls are ignored.

A penalized contestant's reaction is measured from their personal unlock without adding 2.5 seconds to their ranking duration. The early report is client-trusted because the server cannot observe when a button appeared enabled locally; once stored, rules enforce the penalty before accepting a submission. Older rooms retain browser-local penalties and ignore premature Space presses.

Example: on a 300-point ordinary question, Alice answers incorrectly and Bob answers correctly. Standard play gives Alice 0 and Bob +300. Competitive play gives Alice -300 and Bob +300. Bob receives the next selection turn in either case.

### Text answers for all players

During frozen answer review, the host can use up/down arrows in the overview to
reorder unpresented answers. Before the first reveal all rows can move; afterward
the visible answer and judged rows stay fixed. Position numbers and Presenting/Up
next labels show the queue. Arrange the next answer before judging the current
one, because judgment immediately reveals the next answer. Each move is saved
for this question and survives refresh; new questions use the default order.


Enabling `isTextAnswerQuestion` replaces Buzz for that question only. At opening,
the game captures a fixed roster of contestants, ordered by player ID. Host and
spectators cannot submit; disconnected contestants remain in the roster. There is
no buzzer delay, race, penalty or answer countdown. Question text and all media
formats, start/stop points and replay settings remain available.

Contestants explicitly Send 1–40 Unicode code points after trimming surrounding
whitespace. Empty/whitespace-only, multiline and oversized answers are rejected.
Typing is local; each successful send replaces only that player's previous saved
answer. Saved feedback follows server acknowledgment. Offline/failed submissions
show an error for retry; unsent drafts need not survive refresh.

The editor offers **Default** for typed answers and **Minigame** for game results.
Minigame mode requires one external HTTPS game URL. A game URL is enough
to save the question. Authors can also provide question or official answer text and
media. Contestants and spectators see the game automatically during answering.
The host can open the game on demand and see its URL. Cortex Rush ignores messages
from host and spectator copies. Contestants and spectators do not see the URL in
the quiz interface, though their browsers still need it to load the game.

For these questions the game sends a single line of 1–40 Unicode code points
after trimming. The quiz saves it automatically and shows the result once saved.
Each successful save replaces the previous result while answers are open. A
failed save leaves the previous result in place and can be retried. Reloading the
game may reset its progress. Manual entry is unavailable for game questions.

The host panel shows the count, names, and elapsed submission times without the
answer text. The clock starts on each contestant's device when the question first
appears. A refresh starts a new clock. Each successful Send saves the time at
which Send was pressed, including resubmissions with identical text. The host sees
seconds to one decimal place beside each timed submission during answering and review.
Timings are client-reported and stored in a separate host-readable document.
Older untimed answers and missing submissions have no displayed duration.
For game results the elapsed time is captured when the quiz receives the result and
retained on retry. The host uses the same freeze, review, and scoring controls.
While answers are missing, End answering requires a two-second hold to close
the phase. Releasing early or losing focus cancels the hold. Once all rostered
contestants have a saved answer, it becomes a single-click Review answers button.
The phase never closes automatically. Only submissions committed before
closure count; the frozen map includes empty strings for missing answers. Refresh
restores saved answers and the current shared phase. Answers are UI-concealed shared
data, not confidential against inspecting the room document.

During review everyone sees the current player's name and review position. The host
clicks Reveal answers once to show the first contestant's answer. Each judgment
automatically shows the next contestant's answer.
Question text and question media disappear for contestants and spectators as soon
as Answering ends, including before the initial Reveal answers click, and remain
hidden throughout review. The host keeps the question text/media and controls.
The answer-review section is centered in the play area for contestants and
spectators; the host sees it first, above the question text and media.
Immediately below that section, only the host sees a table of all rostered
contestants' avatars, names, and frozen answers in review order. The table appears
as soon as review starts, before the initial Reveal answers click, and retains
already judged and missing answers until Continue/Finish. It uses the existing
room snapshot for answer text and a separate host-only listener for timings.
The submitted answer text remains shared room data.
Each judgment also saves its points delta in the shared text-answer round,
atomically with scoring and history. The host-only overview combines avatars and
names in the Player column and shows signed deltas in a Points change column:
positive green, negative red, zero gray; unjudged or unavailable deltas show a dash.
After the first judgment, contestants and spectators see centered, wrapping tags
below the current answer containing each assessed player's avatar, name, and
points change. Tags accumulate after each judgment and remain alongside the
official answer until Continue/Finish, using the same colors
and dash for unavailable deltas. The host keeps the existing table without a list.
The host's table remains visible after the final judgment until Continue/Finish.
Results survive refresh and are not rewritten
by later manual score edits or reversals. Existing rounds without saved deltas
show only judgments recorded by the updated client; no values are inferred.
Empty answers show translated,
semi-transparent italic “Nothing” and are judged normally. Accept adds the selected
amount; Deny costs zero in standard mode or subtracts the amount in competitive mode.
Competitive Skip changes neither points nor answer statistics/streaks. Accept counts
as correct and advances streaks; Deny counts as incorrect and resets them, including
zero-point judgments. Buzz-related achievements do not count text submissions.

The host panel permits nonnegative safe integer amounts, including zero, with
100/200/400 adjustment increments by round and a zero floor. Amounts need not be
multiples of the increment. Every next contestant resets to the question value;
unsaved adjustments reset on refresh. Score overflow is rejected. Each judgment
advances to the next visible answer without another reveal click. There is no
whole-question Skip/Reveal during this flow. The final judgment marks the question
done and reveals its official answer, then normal Continue returns to the board or
round standings. At the official reveal, each contestant who received a positive
points delta has an equal chance to receive the next selection turn. If nobody
received positive points, the current picker keeps the turn.

Question media continues during submissions and pauses for review. Judgments,
scores, history and recap commit atomically once. History omits submitted text;
nonzero changes support score reversal without undoing judgments/statistics. Continue
and explicit Finish clear the submitted text and timings. Existing unflagged questions retain
their Buzz behavior and existing rooms need no migration.


### Assess all at once

Text-answer questions can optionally enable **Assess all at once** in either pack
editor layout. It is off by default; existing packs and rooms retain sequential
assessment. Disabling Text Answer (including selecting Surprise) clears the option.
The saved choice is frozen with the pack and captured when the question opens.

Submission and closing controls are unchanged. During bulk review the host sees
all frozen answers in roster order, with no reorder controls. Every points input
starts at zero and accepts signed safe integers. Minus/plus use the current round's
100/200/400 increment. Check sets the question value; Cross sets zero in standard
mode and the negative question value in competitive mode. Custom negative values
are allowed in either mode. Positive values are green, negative red, and zero gray.

Valid edits save on blur or shortcut clicks and survive refresh. Scores do not
change during review. Contestants and spectators see only a waiting message in
the review area; draft concealment is UI-only, like existing shared answers.
**Reveal results** flushes valid unsaved edits, then atomically applies all deltas,
records history/recap, and reveals the official answer. Everyone sees the same
Player / Answer / Points change table instead of points tags. A host checkbox below
the review table, enabled by default for each question, controls whether submitted
answers appear in participant/spectator results. When unchecked, they see names
and points only; the host keeps all answers. The choice saves during review,
survives refresh, and locks on reveal. Missing submissions
show “Nothing”; untouched zero rows may be revealed. The reveal uses the same
random selection rule as sequential assessment. Only the host table shows timings.

The final value determines statistics: positive means correct, negative means
incorrect, and zero is neutral (including standard-mode Cross). Check/Cross do not
store a separate correctness judgment. Revision/session guards reject stale edits
and duplicate reveals. No submitted text is retained in history or recap.

Release updated Firestore rules before the frontend when deployment is authorized;
reload older clients before playing bulk-assessment questions. No migration, index,
or ImageKit Worker release is needed.

## 5. Surprise questions

### Assignment and answering

When the host selects a surprise question, they choose a specific non-host contestant or a random contestant. The shared avatar reel runs for four seconds with player names hidden, then holds the chosen avatar and player name for another two seconds; the host client then opens the question.

Only the assigned contestant answers. There is no ordinary buzzer contest or buzz-triggered ten-second countdown for this question. The host marks their answer correct or incorrect, revealing the solution, marking the question done, and assigning them the next selection turn. This prepares the scoring activity; judging alone does not add/subtract the printed board value.

### Building the possible score changes

The question defines minimum and maximum magnitudes, normalized to positive multiples of 100 with maximum at least minimum. Editor defaults are 100 through 500. For older question data without an explicit maximum, runtime normalization can use the stored question value.

1. Starting at the minimum, build magnitudes in steps of 100 for round 1, 200 for round 2, or 400 for round 3, with both signs, stopping before exceeding the maximum. The maximum appears only when reached by that increment. For 100–500, the magnitudes are `100, 200, 300, 400, 500` in round 1, `100, 300, 500` in round 2, and `100, 500` in round 3. Legacy single-round packs use steps of 100.
2. If the answer is correct, prune negative values. If incorrect, prune positive values.
3. From that sign, remove the largest magnitudes first. For `N` magnitudes, remove `min(N - 1, floor(0.8 * N))` entries, never eliminating that sign entirely.
4. Shuffle the remaining values for the selected scoring mechanic.

With the default range in round 1:

| Judgment | Remaining values |
| --- | --- |
| Correct | +100, +200, +300, +400, +500, -100 |
| Incorrect | -100, -200, -300, -400, -500, +100 |

A correct answer can still lose points; an incorrect answer can still gain points. If minimum equals maximum, both signs remain regardless of judgment. There is no zero-point entry in this generated pool.

### Wheel

The assigned contestant or host starts the wheel after judging. In current-format rooms (`dataVersion: 2`, `recapVersion: 1`, `buzzerPolicyVersion: 1`), the app persists one selected entry and a server-stamped spin identity/start time without changing scores. Everyone uses the same six-second animation timeline. Refreshing or receiving a late snapshot resumes at the elapsed position; after the deadline the wheel is shown settled. The result label stays hidden until the animation ends, and a committed award settles the wheel before its score is displayed.

After the deadline, either the host or selected contestant can complete the award. The score, application marker, history, and recap commit together exactly once; Firestore rejects early completion even if a client clock runs ahead. Mounted authorized clients retry after refresh/reconnect and show pending/retry feedback. If both are disconnected, the pending award waits for either to return. Continue and explicit Finish cannot discard an unresolved judged surprise award. These guarantees require current-format rooms and updated clients and rules; older rooms retain their existing version markers.

Older rooms retain numeric client timestamps and their existing history/recap format.
The assigned contestant or host can still start the wheel and apply its award after
the six-second animation, including after refresh. This compatibility path does not
add the current room's server-enforced deadline or migrate its version markers.

### Hidden table

The remaining values are shuffled into hidden cells with animal icons. The assigned contestant or host chooses one cell. The selection and signed score change are committed together in a transaction, which rejects a repeated selection. The displayed grid uses approximately square dimensions and contains one selectable cell per remaining value, with blank padding slots if needed. Continuing is enabled once the choice and score application are complete.

### Skipping and score examples

The host can skip an unjudged surprise question to reveal it without running its scoring activity. This gives no new points and does not transfer the selection turn. Once a surprise answer is judged, its scoring activity must complete before the normal Continue control becomes available.

If a contestant has 200 points, answers correctly, and receives -100, their total becomes 100. If they answer incorrectly and receive +100, their total becomes 300. Both outcomes follow the same rules in standard and competitive rooms.

## 6. Media, prizes, and host controls

Question and answer content can contain text, images, audio, or video. Question audio/video uses a host start action with a shared scheduled start timestamp, currently 600 ms ahead of the host's local time. Browser playback restrictions and connection delays can affect actual playback. Buzzer unlock is based on question opening, not on pressing media Play.

Question audio/video may contain up to five owner-defined stop points. The host's
initial Play authorizes playback from zero to the first unreleased stop. Each
client pauses and clamps its player at that boundary. When the host's player reaches
it, **Continue after stop** becomes available in the host panel. A successful host
action releases exactly one stop. Waiting clients resume automatically unless
locally paused or blocked by browser autoplay; slower clients pass stops already
released without pausing or jumping forward. The final release permits the last
segment through the end. There is no wait for every contestant or spectator.

Video playback first tries sound. If the browser denies autoplay, it retries once muted and shows **Tap to unmute**. If muted video is also blocked, or audio requires a gesture, a local Resume action remains available. Loading, interruption, and format/network failures have distinct feedback. Browser policy can still require a tap. Delayed clients start at zero, including short clips, without skipping elapsed host time. These fallbacks do not write playback acknowledgements to Firestore.

A new question or host replay resets local progress, completion, errors, and stale pauses. A legitimate buzz pause before the first host start of the same question remains effective. Refresh in the same tab restores that same playback session's progress and pause state.

For stop-point media, before a client's own playback reaches the end, its timeline and playback speed
are locked, with numbered markers for pending/released stops. Volume remains local
and available. Ordinary pause/play controls are hidden; a limited Resume appears
after a buzz pause, browser interruption, or autoplay rejection. A host release
does not cancel a local buzz pause. Seeking, replay, and normal controls unlock only
after that client finishes the last authorized segment; markers then become
inactive when the creator permits participant replay. This first-playback restriction
also applies to question media without stops. When participant replay is disabled,
independent controls remain locked even after completion.
Answer media retains its existing unrestricted controls.

In both Form and Table pack editors, the question audio/video panel offers **Allow
participants to freely control media after playback ends**, checked by default.
It is stored as `questionMedia.allowParticipantMediaReplay` alongside the asset and
saved with the pack. Older media with no field defaults to enabled. Replacing
audio/video preserves the preference; removing the attachment and adding a new one
starts with the default. Answer-media and image panels do not show this option.
The saved value is frozen with the pack at game start; later source edits do not
change an active game. Any old game-wide preference is ignored.

Checked: ordinary question audio/video unlocks independent participant controls
after each viewer completes their own first playback. Unchecked: participants and
spectators cannot use ordinary play/pause, seeking, or replay before or after
completion. This applies to audio/video with or without stop points and survives
refresh. Only a fresh host-authorized playback session can replay the media.
Limited recovery Resume can still finish an interrupted authorized segment without
seeking; local volume remains available.

The host sees no checkbox or help control during play. When the mode is unchecked,
a notice says the replay-after-completion mode is disabled for this question and
the host fully controls media for everyone. Host panel Start/Continue/Replay actions affect all
viewers. With stops, only Start/Continue appears during initial playback; Continue
is visibly disabled until the host reaches the pending boundary. Shared Replay
becomes available when the host finishes and resets the playback session and stops
only when the creator disabled the replay-after-completion mode. Without stops,
shared Replay remains available after start only in that disabled mode. When the
mode is enabled, shared Replay is hidden and regular local Play/Pause, seeking,
and native video controls appear beneath the host's media after the host completes
the first full playback. Before completion, or when the mode is disabled, those
local host controls remain hidden/disabled; volume remains local.
Recovery Resume still allows an interrupted host playback to
finish its authorized segment. Participant controls remain beneath their media.

The question-mark beside the editor checkbox opens the same keyboard-accessible
help dialog, including when editing in the Table question dialog. The introduction
comes first, then a 30-second example comparing both settings with and without
stops, followed by detailed cases. The title and close icon remain visible while
scrolling; there is no footer Close button. Escape closes only the help dialog and
restores focus to its trigger. Answer media and pack previews are unaffected.

For the locked-first-playback mode and stop-point media, refresh in the same tab restores saved local progress and pause/completion state,
keyed to that user, room, question, media, and playback session. Restored progress
is clamped to host permission. New clients start at zero and can cross already
released stops; host completion does not unlock another client's controls. Storage
unavailability falls back to in-memory progress. Reveal stops gated question media
and disables continuation; board/question changes and game finish clear the shared
session. Stale or repeated Continue requests cannot release additional stops.

The player checks boundaries on playback events, timers, and foreground recovery.
Browser scheduling can cause brief overshoot before clamping; stopping is not
sample-exact. These controls enforce the app's UI flow, not confidentiality of the
underlying external media URL or restrictions on modified clients. Firestore rules
restrict shared media permission writes to the host. Stop-point games require the
updated frontend and rules together, with clients reloaded; no migration is needed.

An accepted buzz attempt signals a pause to media on that contestant's client. Do not assume this pauses every participant's player. Volume controls are local. Answer media is presented with the revealed answer; the host has advance access to answer content.

During an active question, the host's media start, judging, skip/reveal, wheel start, and continue controls share one panel with the current answerer and ordinary-answer timer. When the question area has at least 56rem of available width, this panel sits on the right; narrower layouts place it below the content with full-width touch controls. The wheel/table remains in the question content, and contestant/spectator controls keep their existing layout. Skip/reveal still requires a two-second hold, and continue remains unavailable while a surprise award is unresolved.

Hold-to-confirm controls show a translated, four-second guidance toast when a mouse/touch press is released inside the button, or Enter/Space is released, before confirmation. The toast states the required duration: two seconds for skip/reveal and three seconds for category removal or early finish (on the board or between rounds). Repeated incomplete presses refresh a single toast; starting another hold clears it. Moving outside the button, pointer cancellation, lost capture, and focus loss cancel silently. A completed hold confirms only once, including when a keyboard key continues repeating. The toast does not intercept input or move focus.

The controls panel keeps a 17rem width throughout question phases, capped by the available space on narrow screens. The shared question-media launch action is available only before answer reveal; it does not control answer media.

Each contestant's leaderboard tile has a host-only Edit points action. Its dialog shows an editable integer total with -100/+100 controls. Games with scoreHistoryVersion: 1 also show up to three recorded changes to that contestant's points, newest first, from the ten minutes before the dialog opened plus any new changes. The cutoff stays fixed while the dialog is open, including retries; reopening resets it. Selected reversals remain saveable after their source becomes older than ten minutes or leaves the displayed top three. Negative scores are allowed. The separate all-player score editor is opened from a host-only button beside the Leaderboard title (in the desktop sidebar or mobile drawer), with one row per contestant and the same left-minus/right-plus controls around each numeric input. These buttons change the draft total by 100; blank, fractional, and unsafe totals cannot be saved.

Revert stages the opposite of a history event's signed points change. Multiple reversals and manual edits can be combined; selecting a pending reversal again cancels it. Each event can be reversed once, including a reversal event itself, allowing undo/redo chains. Already-reversed entries stay visible with their action disabled. Buzzes, zero-point judgments, and wheel starts without awards are excluded. Older records without an identifiable contestant or a reliable signed change cannot be reversed; display names are never used to guess the contestant.

Only Save commits points, append-only history, and recap progression together. Cancel, Close, Escape, and backdrop dismissal discard the draft without writing. Changes to the saved score during editing are preserved: the draft shows the latest score plus the host's pending net adjustment. Save failures retain edits for retry; competing reversals reject the entire save. New reversal records link to their originals, which remain unchanged. Reversals count as manual corrections; they do not undo answer statistics, streaks, category performance, question state, or the question-selection turn. Score changes can affect final ranking.

A pack with both prize images allows the host to open the prize presentation, reveal it, and close it. It is a visual activity and does not automatically award points or deliver a real-world prize.

The history records the implemented events, including question picks, accepted/late buzzes, judgments, surprise results, skips, board resumes, score changes and linked reversals, and game completion. For new rooms, events are separate append-only documents readable exclusively by the game host. The history dialog loads the latest 50 while open and offers older pages; new rooms use immutable scoreHistoryVersion: 1 and persist details.isScoreChange within each existing history write. The per-player points dialog uses one live query for that player's flagged changes at or after its fixed ten-minute cutoff, ordered by recordedAt, normalized batchIndex, and document ID descending, limited to three records. Snapshots replace the displayed list directly; there is no scanning, pagination, candidate cap, or fallback query. Old games without the marker, including embedded legacy rooms, hide the entire recent-changes section and make no related history reads; manual score editing remains available. Selected reversals retain their conflict listeners even after leaving the displayed top three. Retry retains the cutoff; reopening resets it. The composite index on details.playerId, details.isScoreChange, recordedAt, details.batchIndex, and document ID must be ready before releasing this query; missing-index errors show retry feedback. Both stop listening when closed. Players and spectators never receive these history documents. Player buzz and surprise-scoring actions append their events atomically without history read permission. Legacy rooms retain the embedded history array. This remains a session activity record, not a trusted audit or a full gameplay undo system.

## 7. RPS and final results

### Shared RPS rules

Rock beats scissors, scissors beats paper, and paper beats rock. Matching choices are a draw and award no win. A mode of `one` means first to one winning throw; `three` means first to three winning throws, not best-of-three. Choices are submitted by the two participants, throws are resolved, and wins accumulate until the target is reached.

### Host side match

Between questions, the host can select two room members for RPS, including themselves. On completion, the result is shown and recorded in history; the host closes the activity. It does not itself alter trivia scores, establish the final tie-breaker champion, or transfer the selection turn.

### Completed-board tie-breaker

When all questions across all pack rounds are done and the host has returned to the board:

- With a single highest scorer, the host can show final results.
- With multiple contestants tied for highest score, the normal completion control opens the tie-breaker setup.

Only top-score-tied contestants enter this bracket. The host selects pairs and can advance a contestant with a bye. Match winners advance, losers are eliminated, and the last unpaired contestant in a round can advance automatically. Rounds continue until one champion remains. The host then finishes the game.

Quiz scores remain unchanged. Final standings place the tie-breaker champion first and sort other contestants by score descending. Equal scores use player ID order in the live leaderboard, round standings, and final standings, so unchanged scores do not shuffle when room map entries arrive in a different order. This display order does not resolve a gameplay tie; the results UI displays sequential rank numbers.

### Early finish and shared result links

The host can end the game early from a board that still has questions, using hold-to-confirm. This goes directly to finished results without requiring a tie-breaker. Without a recorded champion, the first entry in the score-sorted list is highlighted as winner; an early finish with tied top scores therefore does not guarantee a uniquely resolved winner.

The host is excluded from final standings. A finished game counts as having defined results. Results can also be defined before `finished` when the room is `playing`, all questions are done, no question/reveal is active, and there is either no top-score tie or a recorded champion. A non-participant opening a `?game=` link can see those defined results.

### Donations on final results

One card above the standings groups Like and donation controls, with a divider when both are present. The record banner appears separately above it. Spectators can use donation controls, including on shared results. The pack link saved at game start takes priority. Cloning copies the original link and each owner can then edit their own copy. Later pack edits leave earlier games unchanged.

When the saved link is missing or invalid, the current frontend's optional platform link supplies **Support Cortex Rush**, including on older results. With neither link valid, the donation section stays hidden. The card disappears when neither action is available. **Donate** opens the displayed destination in a new tab. **Show QR code** generates the same link in the viewer's browser. Hiding the code affects only that viewer. QR failures leave the direct link available.

### Lifetime records, plays and likes

With the [statistics Worker](../pack-stats-worker/README.md) enabled, Create Game offers Recently updated, Most played and Most liked buttons only for shared packs. Owned packs stay in recently updated order. An unavailable summary does not mean zero plays. Pack selection, final standings and game completion remain available if the Worker fails.

| Saved result | Play count | Who can like | Record |
| --- | --- | --- | --- |
| Lobby, abandoned game or shared results before explicit finish | Unchanged | Nobody from that game | Unchanged |
| Finished with no contestant or no question marked done | Unchanged | Nobody from that game | Unchanged |
| Finished early after a done question | One play | Host and contestants | Unchanged |
| Finished with all rounds done | One play | Host and contestants | Highest valid contestant score |

Skip marks a question done. This also applies to an entirely skipped board. The same game counts once even if a finish is retried or imported later. One account can have one active like per pack across games. Pressing the heart again removes it. Spectators and people who only open a link cannot vote.

Both scoring modes contribute to one record. Compare final signed totals, including host edits and custom awards. Exclude the host. The RPS champion identifies the holder in a tied game without changing points. A matching score in a later game leaves the earlier holder in place. Prefer a reliable server finish time, then stable game ID for equal or unavailable times. Incomplete historical data can prevent a record without invalidating the play.

Cards and the lobby show the highest score. Only the pack preview pairs it with the original nickname, without an avatar. Cards and previews show plays and hide the likes label and heart when the count is zero. Publishing a private pack exposes the lifetime record on the pack. Edits preserve the record even when the point total becomes harder to beat. Cloning starts a separate history. The host can adjust scores, so the record reflects the saved game and is not independently verified.

After the room finish is confirmed, the host requests processing and contestants check the saved result. A pending result shows a progress message while the app checks for completion. Temporary room sync changes preserve the confirmed record and like state. A failed host notification also triggers a status check in case processing already succeeded.

Signed-in spectators, including shared results viewers, see a read-only banner when a finished game sets a first or improved pack record. It shows the score and any previous score, including for private-pack games. Spectators see no like control, loading message or placeholder. Only hosts and contestants can like the pack.

### Live feedback

A confirmed buzz highlights the winner. Ordinary judgments show a green check or a red cross, with a signed change only when points actually change. Surprise points wait for the award. Host edits display the change without a verdict. Standings move when ranks change, and only a sole leader gets the crown. Round breaks reveal the standings. Results spotlight the winner and celebrate a confirmed first or improved record. A heart burst confirms a like.

For each confirmed score change, the affected contestant sees the signed amount rise through the bottom quarter of the play area and fade out over 1.5 seconds. The leaderboard highlights the entire card green for a gain or red for a loss and counts toward the new total in whole points over two seconds, slowing near the end. Rankings use the actual score immediately. A second change continues from the displayed value.

Initial loads and reconnects establish the current state without replaying past events. Reduced motion shows the final score immediately with static cues. Effects never delay controls, the buzz window or the answer timer.

## 8. Review checks for future changes

### Pack rounds and intermediate standings

The pack editor's Form and Table modes share the same draft, saved pack format,
round limits, ordering rules, point normalization, media, and surprise settings.
Switching editor modes does not change gameplay. Existing packs can be edited in
either mode; older single-round packs retain the same conversion on save.

A pack has 1–3 numbered rounds. Every round has at least one category, and every
category has at least one question. Authors manage rounds through tabs; reordering
categories/questions never moves them between rounds. The selected round has its
own board preview. Prize and surprise-scoring settings remain pack-wide.

New categories start at 100 points in round 1, 200 in round 2, and 400 in round 3.
Adding a question increments the previous question's value by that round's starting
value: `100, 200, 300, ...`, `200, 400, 600, ...`, or `400, 800, 1200, ...`.
Authors can still edit values in multiples of 100; existing values are preserved,
including when deleting a round changes the remaining round numbers. Surprise
scoring ranges retain their existing defaults and owner-configured bounds, but their
score-pool increment follows the current round position: 100, 200, or 400. The editor
shows this increment and its round-based reason below the range inputs. Deleting
an earlier round immediately updates this hint and the increment used in future games;
it does not change the range bounds or board display values. Frozen packs keep their
bounds, and already prepared wheel/table pools remain unchanged.

Start Game freezes all rounds together. The host presents only the current round's
categories, then players select from that round's board. After the final question is
resolved and the host presses Continue, a non-final round enters the shared
intermediate screen. Pending surprise awards must finish first. Standings exclude
the host and show cumulative scores, including negative scores, without final awards
or a tie-breaker. Only the host starts the next round, beginning its category previews.

Scores and the current selection turn carry forward unchanged. Recap statistics,
correct-answer streaks, achievement counters, and score progression cover the entire
game; round boundaries do not reset or finalize them. Final tie-breakers/results use
the existing flow only after the last round. Explicit early finish remains available
from the intermediate screen and saves results and achievements normally.

Refreshes and spectator joins during an intermediate screen restore that screen.
A shared results link cannot treat a round break as a final result. The frozen pack
survives every round boundary and is deleted only on explicit finish. Existing packs,
embedded legacy rooms, and older frozen snapshots remain single-round experiences.

Browser verification on 2026-09-28 used the real editor/game components against a
dedicated Firestore Emulator with simulated identities. English desktop checks
covered legacy-pack conversion, adding three rounds, the round cap, preview and
save/reload; host/contestant/spectator checks covered category presentations,
cumulative negative standings, a round break and refresh, host advancement, turn
carryover, final-only results, and achievement/streak totals across two rounds.
Ukrainian editor tabs and question controls were checked at a 390 px viewport.

Pending manual checks: English/Ukrainian editor tabs on both desktop and mobile,
round deletion, switching tabs during media uploads/replacements/removals, and
responsive host/contestant/spectator round transitions on physical devices.
Also check final-round top-score ties, surprise scoring at a boundary, early
finish during a break, and production Google sign-in and external ImageKit media.

### Active room connection recovery

The active room subscription probes current state with a read-only server transaction after 30 seconds without server confirmation, only while visible and online. Foreground, focus, online, and browser-restoration events coalesce and reuse confirmations newer than 30 seconds. The probe is independent of the watch listener; missed state is applied immediately and the live listener is replaced. Newer live snapshots and pending local writes supersede probe results. An unchanged room is healthy. Normal idle probing budgets two room reads per minute per visible client and no document writes; reconnect subscriptions and rule-dependent reads can add cost.

Cached room data may remain visible while reconnecting, but only server-confirmed data can close a room, remove a participant from the view, or clear the remembered room. A translated connection banner appears after prolonged syncing or immediately on a failed request, and includes a Reconnect action. It clears when the live listener confirms server data again or an independent probe confirms unchanged server state. A probe that finds missed state updates the screen and reattaches the listener.

Recoverable listener failures retry with bounded delays; exhausted retries can be restarted manually or when returning to the foreground/coming online. Access and authentication errors require attention instead of indefinite retries. Safari can suspend background pages, so recovery cannot guarantee updates while the page is suspended. This recovery applies only to the active room subscription. The buzzer listener has its own three short retries described above; history and recap subscriptions keep their existing behavior.

After changes to room recovery or the Firebase SDK, manually compare Safari with a second participant through screen lock, app/tab switching, back/forward navigation, offline/online transitions, and room switching. Confirm questions and scores recover and remain live, idle rooms do not show false warnings, and access-denied/missing-room outcomes remain distinct. Also verify sign-in/out, pack operations, normal play, results, and existing buzzer behavior; run the isolated storage validation harness as an SDK regression check.

These are manual acceptance scenarios, not claims of automated coverage. Use a host and at least two contestant sessions where applicable.

| ID | Scenario and expected result |
| --- | --- |
| GAME-01 | Create a room: competitive mode starts off, questions are available, and at least one contestant is required to start through the UI. |
| GAME-02 | Start: a non-host gets the first turn; host advances previews; only host opens a question, while the current contestant can pulse a suggestion. |
| GAME-03 | Ordinary question: shared two-second lock; one winning answerer; ten-second countdown never judges automatically. |
| GAME-04 | Wrong then correct: apply the mode-specific penalty, lock out the wrong contestant for this question, award the correct contestant, and transfer selection turn. |
| GAME-05 | Competitive early button click: personal unlock becomes shared unlock +2.5 seconds; repeated clicks do not extend it. |
| GAME-06 | Near-simultaneous buzzes: preserve one winner; accepted late attempts within 3.5 seconds produce feedback/history without points or a queued turn. |
| GAME-07 | Skip/reveal then continue: question stays consumed, no new award, selection turn retained, and next question starts with clean buzz state. |
| GAME-08 | Surprise assignment: explicit/random selection excludes host; ordinary buzzing is unavailable; both judgments produce the documented signed pool. |
| GAME-09 | Surprise scoring: exercise wheel and table, both positive and negative outcomes; apply the selected delta and gate Continue until complete. |
| GAME-10 | RPS: draws do not count; three means three wins; side matches do not change quiz state; final bracket champion ranks first without score mutation. |
| GAME-11 | Finish normally, finish early, and open result links: preserve their different tie/result conditions and exclude host from standings. |
| GAME-12 | Spectator/rejoining participant: preserve role, current state, and lack of spectator gameplay controls. |
| GAME-13 | Media/prize/score tools: verify host controls, answer reveal, local volume, recorded score changes, and desktop/mobile layouts. |

## 9. Implementation boundaries

Do not present the following as stronger guarantees than the code provides:

- Much of the host/player workflow is enforced in client controls and handlers. Current room-update security rules broadly allow participant/host updates, with a dedicated competitive-setting restriction; they do not enforce every scoring or turn rule independently.
- Answers and hidden surprise values are included in shared room data. Hiding them in the UI is not confidentiality from a technically inspecting participant.
- Buzz ordering depends on transaction success and estimated client timing, not a dedicated authoritative game server that sorts all clicks.
- Current wheel scoring separates the persisted selection from the atomic award, which is permitted only after the shared animation deadline. Recovery still requires the host or selected contestant online; it is not a scheduled backend job. Result concealment is interface-only, and clock synchronization does not guarantee identical display timing across devices. Table selection and scoring still commit together.
- Host presence is needed for normal progression. Automatic timer adjudication, automatic host replacement, and comprehensive interruption recovery are not established gameplay features.

These are current limitations, not requirements to preserve bugs. Addressing them should be an explicit change with suitable validation and corresponding documentation updates.

## Source map

| Rules | Source |
| --- | --- |
| Room defaults, frozen pack creation and start | [HostSetup.jsx](../src/views/HostSetup.jsx), [roomActions.js](../src/actions/roomActions.js) |
| Admission, capacity, names, avatars | [JoinRoom.jsx](../src/views/JoinRoom.jsx) |
| Lobby, previews, mode toggle, score tools, prize, history | [GameRoom.jsx](../src/views/game/GameRoom.jsx) |
| Board selection, surprise draw, completion controls | [BoardView.jsx](../src/views/game/BoardView.jsx) |
| Buzzing, timers, judging, surprise scoring, media start | [ActiveQuestionView.jsx](../src/views/game/ActiveQuestionView.jsx) |
| Question transactions, RPS state and advancement | [gameActions.js](../src/actions/gameActions.js) |
| RPS presentation and participant controls | [RockPaperScissorsManager.jsx](../src/components/RockPaperScissorsManager.jsx), [HostRpsModal.jsx](../src/components/HostRpsModal.jsx) |
| Ranking and defined-result conditions | [ResultsView.jsx](../src/views/game/ResultsView.jsx), [gameResults.js](../src/utils/gameResults.js) |
| Pack values and mechanic defaults | [PackCreator.jsx](../src/views/PackCreator.jsx), [constants.js](../src/constants.js) |
| Links, roles on reconnect, clock and media behavior | [App.jsx](../src/App.jsx), [useServerClock.js](../src/hooks/useServerClock.js), [QuestionMedia.jsx](../src/components/QuestionMedia.jsx) |
| Backend authorization boundaries | [firestore.rules](../firestore.rules) |

## Predefined pack themes

Pack authors choose Default, Halloween, Musical Matcha, Cosmic Voyage, Movie Premiere, Winter Lodge, or Neon Arcade after Prize in the editor. Board and question previews use the draft theme; the editor and pack listings retain their normal appearance. Halloween customizes room colors, decorative text, question backgrounds, and contestant avatars. It does not change gameplay rules.

Room creation snapshots the saved pack theme in an immutable room themeId. Starting still freezes the latest question content, but source theme edits never change an existing room. Shared results retain the room theme after snapshot deletion. Existing packs and rooms default to the original appearance without migration. The Halloween pool uses all 15 avatars and Musical Matcha all 13 before balanced reuse; rejoining players retain their avatars and rooms still support 20 contestants plus the crowned host.

Validate with npm run lint, npm run build, and the single scripts/verify-game-storage.mjs entry point against a dedicated local Firestore Emulator. Publish the updated Firestore rules and frontend together only when deployment is explicitly authorized. No Worker release, indexes, or migration is needed.

Pending browser checklist: English/Ukrainian; desktop/mobile; host, contestant, spectator; all seven themes’ previews, lobby, category introductions, board, ordinary/surprise questions, answer reveal, wheel/table, prize, dialogs, RPS, round breaks, and shared results. Check reduced motion, keyboard focus, long headings, and returning to unthemed screens.

Musical Matcha uses dark green surfaces, soft rose accents, matcha highlights, musical-note ordinary backgrounds, musical surprise emoji, and a cycling pool of 13 creatures on the hidden table. Its Ukrainian Buzz label is “Тиць” and table title is “Приховані створіння”. This is presentation-only; scoring, turn behavior, timers, and room theme locking are unchanged. See the [completed Musical Matcha theme brief](pack-theme-music.md).

The four additional themes provide 14 contestant avatars each, balanced reuse, localized English/Ukrainian headings, palette-matched effects, wheel colors, and hidden-table symbols. Cosmic Voyage uses cyan/lavender space styling; Movie Premiere uses burgundy/champagne cinema styling; Winter Lodge uses frosty blue, festive red, snowy white, and warm gold Christmas/New Year styling; Neon Arcade uses indigo/pink/turquoise arcade styling. See the completed theme briefs: [Cosmic Voyage](pack-theme-cosmic.md), [Movie Premiere](pack-theme-cinema.md), [Winter Lodge](pack-theme-winter.md), [Neon Arcade](pack-theme-arcade.md). Each ordinary-question background uses one emoji type that is excluded from that theme’s contestant avatar pool; surprise backgrounds may mix emoji. Gameplay and room-theme locking are unchanged.


## Optional host hints

Categories and questions support an optional **Hint for Host** of up to 200
characters (using the editor's JavaScript string length). Both Form and Table
editors provide a text field and character counter. Empty or whitespace-only
hints show nothing; meaningful line breaks are preserved.

During each round's category introductions, the host sees the category hint
beneath its name as centered italic text in the title's theme color, with a smaller
matching hint heading and no background or border. On the board, only the host sees
a small question mark in the top-right corner of categories with a hint. Selecting
anywhere on that category header opens the hint in a dialog. Close it with the
close button, Escape, or a backdrop click. During an active question, the host sees its hint immediately
before the Answer section, before and after reveal, for Buzz, Surprise, and Text
Answers. Contestants, spectators, and player-style pack previews never render
hints. This is UI-only visibility: hints remain in shared pack data, like answers.
Hints are frozen at game start, so later source edits do not affect an active game.
Existing packs without hints remain compatible; no migration is required.

Pending browser checks: create/edit/clear hints in Form and Table, switch modes,
reorder, save/reload, and check the 200-character limit. Verify category transitions
in multiple rounds and all question modes before/after answer reveal as host,
contestant, and spectator, in English/Ukrainian at desktop/mobile widths.
