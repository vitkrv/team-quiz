import assert from 'node:assert/strict';
import { collection, doc, FieldPath, getDocFromServer, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { buzzInputState, createReactionOrigin, rankBuzzAttempts } from '../src/utils/buzzerPolicy.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function verifyBuzzer({ actions, check, denied, hostDb, playerDb, lateDb, spectatorDb, seedDb, ref, roomRef, event, t, client }) {
    await check('buzzer: monotonic origins preserve refresh elapsed time and personal-unlock fallback', async () => {
        const fresh = createReactionOrigin({ savedAt: 0, fallbackAt: 0, wallNow: 10000, serverNow: 12000, monotonicNow: 200 });
        assert.equal(fresh.monotonic, 200); assert.equal(fresh.wall, 10000);
        const restored = createReactionOrigin({ savedAt: 10000, fallbackAt: 0, wallNow: 15000, serverNow: 25000, monotonicNow: 50 });
        assert.equal(550 - restored.monotonic, 5500);
        const personal = createReactionOrigin({ savedAt: 0, fallbackAt: 14500, wallNow: 13000, serverNow: 15000, monotonicNow: 100 });
        assert.equal(200 - personal.monotonic, 600);
    });
    await check('buzzer: collection input, local grace boundaries, refresh and personal penalties', async () => {
        const race = { openedAt: 1000, openingDelayMs: 2000, firstAcceptedAt: 3000,
            phase: 'collecting', attempts: {}, penalties: {} };
        const input = (overrides = {}) => buzzInputState({ race, uid: 'player', eligible: true, online: true,
            pending: false, submitted: false, competitive: true, now: 4800, monotonicNow: 200,
            origin: 200, ...overrides });
        assert.equal(input({ now: 2999, origin: null }).canClick, false);
        assert.equal(input({ now: 3000, origin: null }).canClick, true);
        assert.equal(input({ now: 5000, monotonicNow: 1199 }).canClick, true);
        assert.equal(input({ now: 5000, monotonicNow: 1200 }).canClick, false);
        assert.equal(input({ now: 4999, monotonicNow: 5000 }).canClick, true);
        assert.equal(input({ now: 5000, origin: null }).canClick, true);
        for (const phase of ['resolved', 'cancelled']) {
            assert.equal(input({ race: { ...race, phase }, origin: null }).canClick, false);
        }
        for (const overrides of [{ eligible: false }, { online: false }, { pending: true }, { submitted: true },
            { race: { ...race, attempts: { player: {} } } }]) assert.equal(input(overrides).canClick, false);
        const restored = createReactionOrigin({ savedAt: 10000, fallbackAt: 0, wallNow: 11200,
            serverNow: 5000, monotonicNow: 200 });
        assert.equal(input({ now: 5000, origin: restored.monotonic }).canClick, false);
        assert.equal(input({ now: 4800, race: { ...race, penalties: { player: 5500 } } }).canClick, false);
        assert.equal(input({ now: 5500, origin: null, race: { ...race, penalties: { player: 5500 } } }).canClick, true);
        assert.equal(input({ localPenalty: 5500 }).canClick, false);
        assert.equal(input({ now: 2999, race: { ...race, phase: 'open' } }).canClick, true);
        assert.equal(input({ now: 2999, competitive: false, race: { ...race, phase: 'open' } }).canClick, false);
    });
    await check('buzzer: failed submission recovery distinguishes deadline, saved press and actual failures', async () => {
        const submission = { raceId: 'race', uid: 'player', operationId: 'op' };
        const room = { buzzerPolicyVersion: 1, buzzerRoundId: 'race', activeQuestionId: 'q', status: 'playing',
            players: { player: { isHost: false } }, incorrectBuzzedIds: [] };
        const race = { raceId: 'race', questionId: 'q', phase: 'collecting', firstAcceptedAt: 3000,
            openedAt: 1000, openingDelayMs: 2000, penalties: {}, attempts: {} };
        const permission = Object.assign(new Error('write denied'), { code: 'permission-denied' });
        const unavailable = Object.assign(new Error('write unavailable'), { code: 'unavailable' });
        const recover = (error, state = { room, race }, now = 5000) =>
            actions.recoverBuzzSubmission(error, async () => state, submission, () => now);
        assert.equal(await recover(permission), 'collection-closed');
        await assert.rejects(recover(permission, undefined, 4999), (error) => error === permission);
        await assert.rejects(recover(unavailable), (error) => error === unavailable);
        await assert.rejects(recover(permission, { room, race: { ...race, penalties: { player: 6000 } } }),
            (error) => error === permission);
        await assert.rejects(actions.recoverBuzzSubmission(unavailable, async () => { throw permission; }, submission),
            (error) => error === unavailable);
        assert.equal(await recover(unavailable, { room: { ...room, buzzedPlayerId: 'player' },
            race: { ...race, phase: 'resolved', attempts: { player: { operationId: 'op' } } } }), 'accepted');
        assert.equal(await recover(permission, { room, race: { ...race, attempts: { player: { operationId: 'other' } } } }),
            'already-submitted');
        assert.equal(await recover(permission, { room, race: { ...race, phase: 'cancelled' } }), 'race-ended');
    });
    const players = { host: { name: 'host', isHost: true, score: 0 }, player: { name: 'player', isHost: false, score: 0 }, late: { name: 'late', isHost: false, score: 0 } };
    const pack = { ownerId: 'host', name: 'Buzzer policy', categories: [{ id: 'cat', name: 'Category', questions: [
        { id: 'q1', text: 'Question', answer: 'Answer', points: 100 },
        { id: 'q2', text: 'Next', answer: 'Answer', points: 100 },
        { id: 'surprise', text: 'Surprise', answer: 'Answer', points: 100, isSurpriseQuestion: true }
    ] }] };
    await setDoc(ref(hostDb, 'packs', 'buzz-pack'), pack);
    const make = async (roster = players, direct = false, settings = { openingDelayMs: 500, collectionMs: 5000 }, trueCompetitiveMode = true) => {
        const id = await actions.createRoom({ hostId: 'host', packId: 'buzz-pack', pack, status: 'lobby', trueCompetitiveMode,
            players: roster, activeQuestionId: null, answerRevealed: false, buzzedPlayerId: null,
            buzzTimestamp: null, buzzUnlockAt: 0, buzzAttempts: {}, incorrectBuzzedIds: [], history: [event('room_created')] });
        const host = roomRef(hostDb, id);
        if (!direct) await updateDoc(roomRef(seedDb, id), { buzzerPolicyVersion: 1 });
        else {
            const buzzSettings = settings;
            // A write identical to the defaults is a no-op, so attempt a real change.
            await denied(updateDoc(roomRef(playerDb, id), { buzzSettings: { openingDelayMs: 500, collectionMs: 5000 } }));
            await denied(updateDoc(host, { buzzSettings: { ...buzzSettings, collectionMs: 1250 } }));
            await updateDoc(host, { buzzSettings });
        }
        await actions.startGame(host, { id: 'host', name: 'host' }, t);
        await updateDoc(host, { status: 'playing' });
        await actions.handlePickQuestion(host, 'q1', 'host', event('question_picked'));
        return { id, host, raceRef: doc(host, 'buzzer', 'current'), player: roomRef(playerDb, id), late: roomRef(lateDb, id) };
    };
    const read = async (target) => (await getDocFromServer(target)).data();
    const unlock = async (game) => {
        // Set a controlled clock on fixture state; all contestant actions still use real rules.
        await updateDoc(doc(roomRef(seedDb, game.id), 'buzzer', 'current'), { openedAt: Timestamp.fromMillis(Date.now() - 2100) });
        return (await read(game.raceRef)).raceId;
    };
    const closeWindow = async (game) => {
        const race = await read(game.raceRef);
        await sleep(Math.max(0, race.firstAcceptedAt.toMillis() + 2050 - Date.now()));
    };
    await check('direct buzz: Standard hosts can customize both timers without enabling penalties', async () => {
        const settings = { openingDelayMs: 1500, collectionMs: 3500 };
        const g = await make(players, true, settings, false);
        const race = await read(g.raceRef);
        assert.equal((await read(g.host)).trueCompetitiveMode, false);
        assert.equal(race.openingDelayMs, settings.openingDelayMs);
        assert.equal(race.collectionMs, settings.collectionMs);
        await denied(actions.reportEarlyBuzz(g.player, race, 'player', 'player'));
        await denied(updateDoc(g.host, { buzzSettings: { ...settings, openingDelayMs: 0 } }));
    });
    await check('direct buzz: strict timeout, host recovery, fresh race and stale submission rejection', async () => {
        const g = await make(players, true, { openingDelayMs: 0, collectionMs: 1000 });
        const { raceId } = await read(g.raceRef);
        const first = { uid: 'player', operationId: 'one', reactionMs: 240, raceId };
        const second = { uid: 'late', operationId: 'two', reactionMs: 150, raceId };
        assert.equal(await actions.submitDirectBuzz(g.player, first), 'accepted');
        await denied(actions.finalizeBuzz(g.host, raceId, 'host'));
        const race = await read(g.raceRef);
        assert.equal(race.collectionMs, 1000);
        await sleep(Math.max(0, race.attempts.player.acceptedAt.toMillis() + 1050 - Date.now()));
        assert.equal(await actions.submitDirectBuzz(g.late, { ...second, expired: () => true }), 'collection-closed');
        assert.equal(await actions.finalizeBuzz(g.host, raceId, 'host'), true);
        assert.equal(await actions.finalizeBuzz(g.host, raceId, 'host'), false);
        await actions.updateRoom(g.host, { buzzedPlayerId: null, buzzTimestamp: null, buzzAttempts: {}, incorrectBuzzedIds: ['player'],
            history: [event('answer_incorrect', 'host', { playerId: 'player', questionId: 'q1', points: -100 })] });
        const fresh = await read(g.raceRef);
        assert.notEqual(fresh.raceId, raceId);
        assert.equal(fresh.openingDelayMs, 0);
        assert.equal(await actions.submitDirectBuzz(g.late, second), 'race-ended');
        assert.equal(await actions.submitDirectBuzz(g.player, { ...first, raceId: fresh.raceId }), 'ineligible');
        assert.equal(await actions.submitDirectBuzz(g.late, { ...second, raceId: fresh.raceId }), 'accepted');
        assert.equal(await actions.finalizeBuzz(g.host, fresh.raceId, 'host'), true);
        assert.equal((await read(g.host)).buzzedPlayerId, 'late');
    });
    for (const count of [2, 10, 30]) await check('direct buzz: ' + count + ' simultaneous presses', async () => {
        const roster = { ...players };
        const clients = [['player', playerDb], ['late', lateDb]];
        for (let i = 2; i < count; i++) {
            const uid = 'direct' + i;
            roster[uid] = { name: uid, score: 0, isHost: false };
            clients.push([uid, client(uid)]);
        }
        const previous = await make(roster);
        const previousId = await unlock(previous);
        const baselineStart = performance.now();
        const baseline = await Promise.all(clients.map(async ([uid, db], i) => {
            const outcome = await actions.submitBuzz(roomRef(db, previous.id), previousId, uid, 3000 - i, uid);
            return { outcome, ms: performance.now() - baselineStart };
        }));
        const accepted = baseline.filter(item => item.outcome === 'accepted').map(item => item.ms).sort((a,b) => a-b);
        assert.ok(accepted.length && baseline.every(item => ['accepted', 'collection-closed'].includes(item.outcome)));
        console.log('V1 confirmed/total, ms (median/p95)', accepted.length, count,
            accepted[Math.ceil(accepted.length / 2) - 1], accepted[Math.ceil(accepted.length * .95) - 1]);
        const g = await make(roster, true, { openingDelayMs: 2000, collectionMs: 2000 });
        const race = await read(g.raceRef);
        assert.equal(race.openingDelayMs, 2000);
        assert.equal(race.collectionMs, 2000);
        await denied(updateDoc(g.host, { buzzSettings: { openingDelayMs: 0, collectionMs: 1000 } }));
        await actions.reportEarlyBuzz(g.player, race, 'player', 'player');
        await denied(actions.reportEarlyBuzz(g.player, race, 'player', 'player'));
        const raceId = await unlock(g);
        const start = performance.now();
        const submit = ([uid, db], i) => actions.submitDirectBuzz(roomRef(db, g.id),
            { raceId, uid, reactionMs: 3000 - i, operationId: uid });
        const times = await Promise.all(clients.map(async (entry, i) => {
            assert.equal(await submit(entry, i), 'accepted');
            return performance.now() - start;
        }));
        times.sort((a,b) => a-b);
        console.log('Direct Buzz ms (median/p95)', count, times[Math.ceil(count/2)-1], times[Math.ceil(count*.95)-1]);
        const saved = await read(g.raceRef);
        assert.equal(new Set(saved.submissionOrder).size, count);
        assert.equal(Object.keys(saved.attempts).length, count);
        assert.equal(await submit(clients[0], 0), 'accepted');
        assert.ok(await actions.finalizeBuzz(g.host, raceId, 'host'));
        assert.equal((await read(g.host)).buzzedPlayerId, clients.at(-1)[0]);
        const summary = await read(doc(g.host, 'recap', 'summary'));
        assert.equal(summary.players.player.early, 1);
        assert.equal(summary.players.player.buzzes, 2);
    });
    let game;
    await check('buzzer: server opening, immutable marker, eligibility and direct-write protection', async () => {
        game = await make();
        const race = await read(game.raceRef);
        assert.equal(race.phase, 'open'); assert.equal(race.openingDelayMs, 2000);
        await denied(updateDoc(game.host, { buzzerPolicyVersion: 0 }));
        await denied(actions.submitBuzz(game.player, race.raceId, 'player', 0, 'before-unlock'));
        await denied(updateDoc(game.player, { buzzedPlayerId: 'player', buzzTimestamp: Date.now() }));
        assert.equal(await actions.submitBuzz(roomRef(spectatorDb, game.id), race.raceId, 'spectator', 1, 'spectator'), 'ineligible');
        assert.equal(await actions.submitBuzz(game.host, race.raceId, 'host', 1, 'host'), 'ineligible');
        await assert.rejects(actions.submitBuzz(game.player, race.raceId, 'player', NaN, 'nan'));
        await assert.rejects(actions.submitBuzz(game.player, race.raceId, 'player', -1, 'negative'));
        await assert.rejects(actions.submitBuzz(game.player, race.raceId, 'player', Infinity, 'infinity'));
    });
    await check('buzzer: delayed faster reaction wins, duplicate submission is immutable, premature finalization denied', async () => {
        const id = await unlock(game);
        assert.equal(await actions.submitBuzz(game.late, id, 'late', 1000, 'B'), 'accepted');
        await denied(actions.finalizeBuzz(game.host, id, 'host'));
        await sleep(600);
        assert.equal(await actions.submitBuzz(game.player, id, 'player', 500, 'A'), 'accepted');
        assert.equal(await actions.submitBuzz(game.player, id, 'player', 10, 'replacement'), 'already-submitted');
        assert.equal(await actions.submitBuzz(game.player, id, 'player', 500, 'A'), 'accepted');
        await closeWindow(game);
        await Promise.all([actions.finalizeBuzz(game.host, id, 'host'), actions.finalizeBuzz(game.host, id, 'host')]);
        assert.equal(await actions.submitBuzz(game.player, id, 'player', 500, 'A'), 'accepted');
        assert.equal(await actions.submitBuzz(game.player, id, 'player', 10, 'replacement'), 'already-submitted');
        const room = await read(game.host), summary = await read(doc(game.host, 'recap', 'summary'));
        assert.equal(room.buzzedPlayerId, 'player'); assert.equal(room.buzzAttempts.late.deltaMs, 500);
        assert.ok(room.buzzTimestamp.toMillis() >= (await read(game.raceRef)).firstAcceptedAt.toMillis() + 2000);
        assert.equal(summary.players.player.buzzes, 1); assert.equal(summary.players.late.buzzes, 1);
        assert.equal(summary.players.late.closestLate.deltaMs, 500);
        const events = (await getDocs(collection(game.host, 'history'))).docs.map((d) => d.data()).filter((e) => e.type.startsWith('player_buzzed'));
        assert.equal(events.length, 2); assert.ok(events.every((e) => e.actorId === 'host'));
        await denied(getDocs(collection(game.player, 'history')));
    });
    await check('buzzer: wrong answer creates fresh immediate race, excludes answerer, and rejects stale attempts', async () => {
        const old = (await read(game.raceRef)).raceId;
        await actions.updateRoom(game.host, { buzzedPlayerId: null, buzzTimestamp: null, buzzAttempts: {}, incorrectBuzzedIds: ['player'],
            history: [event('answer_incorrect', 'host', { playerId: 'player', questionId: 'q1', points: -100 })] });
        const race = await read(game.raceRef);
        assert.notEqual(race.raceId, old); assert.equal(race.openingDelayMs, 0);
        assert.equal(await actions.submitBuzz(game.player, race.raceId, 'player', 1, 'excluded'), 'ineligible');
        assert.equal(await actions.submitBuzz(game.late, old, 'late', 1, 'stale'), 'race-ended');
        assert.equal(await actions.submitBuzz(game.late, race.raceId, 'late', 400, 'reopened'), 'accepted');
        await closeWindow(game); await actions.finalizeBuzz(game.host, race.raceId, 'host');
        assert.equal((await read(doc(game.host, 'recap', 'summary'))).players.late.buzzes, 2);
    });
    await check('buzzer: simultaneous submissions preserve both captured reactions and operations', async () => {
        game = await make();
        const id = await unlock(game);
        const results = await Promise.all([
            actions.submitBuzz(game.player, id, 'player', 150, 'concurrent-a'),
            actions.submitBuzz(game.late, id, 'late', 120, 'concurrent-b')
        ]);
        assert.deepEqual(results, ['accepted', 'accepted']);
        const race = await read(game.raceRef);
        assert.equal(race.attempts.player.reactionMs, 150);
        assert.equal(race.attempts.player.operationId, 'concurrent-a');
        assert.equal(race.attempts.late.reactionMs, 120);
        assert.equal(race.attempts.late.operationId, 'concurrent-b');
        await closeWindow(game); await actions.finalizeBuzz(game.host, id, 'host');
        assert.equal((await read(game.host)).buzzedPlayerId, 'late');
    });
    await check('buzzer: simultaneous collecting writes and duplicate operations preserve the first acceptance', async () => {
        const thirdId = 'third.player';
        const thirdDb = client(thirdId);
        game = await make({ ...players, [thirdId]: { name: 'Third', score: 0, isHost: false } });
        const id = await unlock(game);
        await actions.submitBuzz(game.player, id, 'player', 200, 'opener');
        const first = (await read(game.raceRef)).firstAcceptedAt;
        const results = await Promise.all([
            actions.submitBuzz(game.player, id, 'player', 200, 'opener'),
            actions.submitBuzz(game.late, id, 'late', 150, 'collecting'),
            actions.submitBuzz(roomRef(thirdDb, game.id), id, thirdId, 180, 'collecting-third')
        ]);
        assert.deepEqual(results, ['accepted', 'accepted', 'accepted']);
        const race = await read(game.raceRef);
        assert.deepEqual(race.firstAcceptedAt, first);
        assert.equal(race.attempts.player.operationId, 'opener');
        assert.equal(race.attempts.late.operationId, 'collecting');
        assert.equal(race.attempts[thirdId].operationId, 'collecting-third');
        await denied(updateDoc(doc(game.late, 'buzzer', 'current'), new FieldPath('attempts', 'late'),
            { playerId: 'late', reactionMs: 0, operationId: 'overwrite', acceptedAt: serverTimestamp() }));
        await denied(updateDoc(doc(game.player, 'buzzer', 'current'), new FieldPath('raceId'), 'stale-race',
            new FieldPath('attempts', 'player'), { playerId: 'player', reactionMs: 1, operationId: 'stale-write', acceptedAt: serverTimestamp() }));
    });
    await check('buzzer: early penalty persists, concurrent reports count once, cannot be cleared or bypassed', async () => {
        game = await make(); const race = await read(game.raceRef);
        await Promise.all([actions.recordEarlyBuzz(game.player, race.raceId, 'player', 'early-a'), actions.recordEarlyBuzz(game.player, race.raceId, 'player', 'early-b')]);
        const penalized = await read(game.raceRef);
        assert.equal(penalized.penalties.player, race.openedAt.toMillis() + 4500);
        assert.equal((await read(doc(game.host, 'recap', 'summary'))).players.player.early, 1);
        await denied(updateDoc(doc(game.player, 'buzzer', 'current'), { penalties: {} }));
        await denied(actions.submitBuzz(game.player, race.raceId, 'player', 1, 'penalty-bypass'));
        await sleep(Math.max(0, penalized.penalties.player + 30 - Date.now()));
        assert.equal(await actions.submitBuzz(game.player, race.raceId, 'player', 10, 'after-penalty'), 'accepted');
        assert.equal((await read(game.raceRef)).attempts.player.reactionMs, 10);
    });
    await check('buzzer: expired submissions cannot enter an unresolved race; host reconnect resolves without extending deadline', async () => {
        const race = await read(game.raceRef);
        await closeWindow(game);
        const before = { room: await read(game.host), race: await read(game.raceRef),
            recap: await read(doc(game.host, 'recap', 'summary')),
            history: (await getDocs(collection(game.host, 'history'))).docs.map((d) => d.data()) };
        assert.equal(await actions.submitBuzz(game.late, race.raceId, 'late', 1, 'too-late'), 'collection-closed');
        assert.deepEqual(await read(game.host), before.room);
        assert.deepEqual(await read(game.raceRef), before.race);
        assert.deepEqual(await read(doc(game.host, 'recap', 'summary')), before.recap);
        assert.deepEqual((await getDocs(collection(game.host, 'history'))).docs.map((d) => d.data()), before.history);
        assert.equal((await read(game.raceRef)).phase, 'collecting');
        await actions.finalizeBuzz(game.host, race.raceId, 'host');
        assert.equal((await read(game.host)).buzzedPlayerId, 'player');
        assert.equal(await actions.submitBuzz(game.late, race.raceId, 'late', 1, 'after-resolution'), 'race-ended');
    });
    await check('buzzer: equal reactions use server order then stable player ID and never earn zero-gap closest-late', async () => {
        assert.deepEqual(rankBuzzAttempts({ b: { playerId: 'b', reactionMs: 1, acceptedAt: 2 }, a: { playerId: 'a', reactionMs: 1, acceptedAt: 2 } }).map((a) => a.playerId), ['a', 'b']);
        game = await make(); const id = await unlock(game);
        await actions.submitBuzz(game.late, id, 'late', 500, 'tie-first');
        await actions.submitBuzz(game.player, id, 'player', 500, 'tie-second');
        await closeWindow(game); await actions.finalizeBuzz(game.host, id, 'host');
        assert.equal((await read(game.host)).buzzedPlayerId, 'late');
        const summary = await read(doc(game.host, 'recap', 'summary'));
        assert.equal(summary.players.player.late, 1); assert.equal(summary.players.player.closestLate, null);
    });
    await check('buzzer: reveal cancels collecting, stale finalization does nothing, next question resets penalties', async () => {
        game = await make(); const id = await unlock(game);
        await actions.submitBuzz(game.player, id, 'player', 300, 'cancelled');
        await actions.updateRoom(game.host, { answerRevealed: true, buzzedPlayerId: null, buzzTimestamp: null, buzzAttempts: {},
            history: [event('question_skipped', 'host', { questionId: 'q1' })] });
        assert.equal((await read(game.raceRef)).phase, 'cancelled');
        assert.equal(await actions.finalizeBuzz(game.host, id, 'host'), false);
        assert.equal(await actions.submitBuzz(game.late, id, 'late', 100, 'after-reveal'), 'race-ended');
        await actions.updateRoom(game.host, { activeQuestionId: null, answerRevealed: false,
            history: [event('board_resumed', 'host', { questionId: 'q1' })] });
        assert.equal((await read(game.host)).activeQuestionId, null);
        assert.equal(await actions.handlePickQuestion(game.host, 'q2', 'host', event('question_picked')), true);
        assert.equal((await read(game.host)).activeQuestionId, 'q2');
        assert.notEqual((await read(game.raceRef)).raceId, id);
        assert.equal((await read(game.raceRef)).questionId, 'q2');
        assert.deepEqual((await read(game.raceRef)).penalties, {});
    });
    let fullRoster, fullConnections;
    await check('buzzer: 30-player concurrent acceptance has no unexplained contention failures', async () => {
        const roster = { host: players.host }, connections = [];
        for (let i = 0; i < 30; i++) { const uid = `buzz${i}`; roster[uid] = { name: uid, score: 0, isHost: false }; connections.push([uid, client(uid)]); }
        game = await make(roster); const id = await unlock(game);
        fullRoster = roster; fullConnections = connections;
        const results = await Promise.allSettled(connections.map(([uid, db], i) => actions.submitBuzz(roomRef(db, game.id), id, uid, 500 + i, uid)));
        assert.ok(results.some((r) => r.status === 'fulfilled' && r.value === 'accepted'));
        for (const [index, result] of results.entries()) {
            assert.equal(result.status, 'fulfilled', `Submission ${index}: ${result.reason?.stack}`);
            assert.ok(['accepted', 'collection-closed'].includes(result.value), `Submission ${index}: ${result.value}`);
        }
        const race = await read(game.raceRef);
        results.forEach((result, index) => {
            const uid = connections[index][0];
            if (result.value === 'accepted') {
                assert.equal(race.attempts[uid].operationId, uid);
                assert.equal(race.attempts[uid].reactionMs, 500 + index);
            } else assert.equal(race.attempts[uid], undefined);
        });
    });
    await check('buzzer: seeded 30-player finalization writes history and recap within rules access limits', async () => {
        const connections = fullConnections;
        game = await make(fullRoster); await unlock(game);
        const acceptedAt = Timestamp.fromMillis(Date.now() - 2100);
        const id = (await read(game.raceRef)).raceId;
        await updateDoc(doc(roomRef(seedDb, game.id), 'buzzer', 'current'), { phase: 'collecting', firstAcceptedAt: acceptedAt,
            attempts: Object.fromEntries(connections.map(([uid], i) => [uid, { playerId: uid, reactionMs: 500 + i, operationId: uid, acceptedAt }])) });
        await actions.finalizeBuzz(game.host, id, 'host');
        const summary = await read(doc(game.host, 'recap', 'summary'));
        assert.ok(connections.every(([uid]) => summary.players[uid].buzzes === 1));
        assert.equal((await getDocs(collection(game.host, 'history'))).docs.filter((d) => d.data().type.startsWith('player_buzzed')).length, 30);
        await actions.handleEndGame(game.host, event('game_finished'));
        assert.equal((await read(game.raceRef)).phase, 'cancelled');
        assert.equal((await read(doc(game.host, 'recap', 'summary'))).finalized, true);
    });
    await check('buzzer: forged acceptance timestamps and other-player submissions are denied', async () => {
        game = await make(); await unlock(game);
        for (const [uid, acceptedAt] of [['player', Timestamp.fromMillis(1)], ['late', serverTimestamp()]]) {
            await denied(updateDoc(doc(game.player, 'buzzer', 'current'), { phase: 'collecting', firstAcceptedAt: serverTimestamp(),
                attempts: { [uid]: { playerId: uid, reactionMs: 0, operationId: 'forged', acceptedAt } } }));
        }
    });
    await check('buzzer: wrong-answer reopening retains another contestant\'s unexpired penalty', async () => {
        const raceId = (await read(game.raceRef)).raceId;
        await actions.recordEarlyBuzz(game.player, raceId, 'player', 'persist-penalty');
        await actions.submitBuzz(game.late, raceId, 'late', 100, 'other-winner');
        await closeWindow(game); await actions.finalizeBuzz(game.host, raceId, 'host');
        const penalty = (await read(game.raceRef)).penalties.player;
        await actions.updateRoom(game.host, { buzzedPlayerId: null, buzzTimestamp: null, buzzAttempts: {}, incorrectBuzzedIds: ['late'],
            history: [event('answer_incorrect', 'host', { playerId: 'late', questionId: 'q1', points: -100 })] });
        assert.equal((await read(game.raceRef)).penalties.player, penalty);
    });
    await check('buzzer: finish cancels unresolved collection and surprise questions have no ordinary race', async () => {
        game = await make(); let id = await unlock(game);
        await actions.submitBuzz(game.player, id, 'player', 100, 'finish-pending');
        await actions.handleEndGame(game.host, event('game_finished'));
        assert.equal((await read(game.raceRef)).phase, 'cancelled');
        assert.equal(await actions.finalizeBuzz(game.host, id, 'host'), false);
        game = await make();
        await actions.updateRoom(game.host, { answerRevealed: true, buzzedPlayerId: null, buzzTimestamp: null, buzzAttempts: {},
            'questionStates.q1': 'done', history: [event('question_skipped', 'host', { questionId: 'q1' })] });
        await actions.updateRoom(game.host, { activeQuestionId: null, answerRevealed: false,
            history: [event('board_resumed', 'host', { questionId: 'q1' })] });
        assert.equal((await read(game.host)).activeQuestionId, null);
        assert.equal(await actions.handlePickQuestion(game.host, 'surprise', 'host', event('question_picked')), true);
        const room = await read(game.host);
        assert.equal(room.activeQuestionId, 'surprise');
        assert.equal(room.buzzerRoundId, null);
        assert.equal((await read(game.raceRef)).phase, 'cancelled');
        id = (await read(game.raceRef)).raceId;
        assert.equal(await actions.submitBuzz(game.player, id, 'player', 1, 'surprise'), 'race-ended');
    });
}
