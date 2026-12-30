import { verifyPackStats } from './verify-pack-stats.mjs';
import { verifyCloning } from './verify-pack-cloning.mjs';
import { verifyScoreEdits } from './verify-score-edits.mjs';
import { verifyTextAnswers } from './verify-text-answers.mjs';
import { verifyRoomSubscription } from './verify-room-subscription.mjs';
import { verifyPackRounds } from './verify-pack-rounds.mjs';
import { verifyMediaStops } from './verify-media-stops.mjs';
import { verifyBuzzer } from './verify-buzzer.mjs';
import { verifyWheel } from './verify-wheel.mjs';
import { verifyGameRecap } from './verify-game-recap.mjs';
// Isolated integration checks. Requires a running Firestore Emulator, never production.
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { initializeApp, deleteApp } from 'firebase/app';
import {
    collection, connectFirestoreEmulator, deleteDoc, deleteField, doc, documentId, Timestamp, getDocFromServer,
    getDocs, getFirestore, limit, orderBy, query, runTransaction, serverTimestamp,
    setDoc, startAfter, terminate, updateDoc, writeBatch
} from 'firebase/firestore';

const endpoint = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(endpoint || '', /^(127\.0\.0\.1|localhost):\d+$/, 'Set FIRESTORE_EMULATOR_HOST to a local emulator');
const projectId = 'demo-game-storage';
const namespace = `storage-check-${Date.now()}`;
const clients = [];
const client = (uid, owner = false, instance = uid) => {
    const app = initializeApp({ projectId, apiKey: 'emulator-only' }, `${namespace}-${instance}`);
    const db = getFirestore(app);
    const [host, port] = endpoint.split(':');
    connectFirestoreEmulator(db, host, Number(port), {
        mockUserToken: owner ? 'owner' : { sub: uid, user_id: uid, firebase: { sign_in_provider: 'google.com' } }
    });
    clients.push({ app, db });
    return db;
};
const hostDb = client('host');
const playerDb = client('player');
const lateDb = client('late');
const spectatorDb = client('spectator');
const adminDb = client('admin');
const seedDb = client('seed', true);
const ref = (db, name, id) => doc(db, 'artifacts', namespace, 'public', 'data', name, id);
const roomRef = (db, id) => ref(db, 'rooms', id);
const eventRef = (db, gameId, id) => doc(roomRef(db, gameId), 'history', id);
const t = (key) => key;
let checks = 0;
async function check(label, fn) {
    await fn();
    checks += 1;
    console.log(`PASS ${label}`);
}
const denied = (promise) => assert.rejects(promise, (error) => error.code === 'permission-denied');

try {
    const response = await fetch(`http://${endpoint}/emulator/v1/projects/${projectId}:securityRules`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: await readFile('firestore.rules', 'utf8') }] } })
    });
    assert.equal(response.ok, true, await response.text());
    await verifyPackStats({ endpoint, namespace, check, seedDb, hostDb, denied });
    await verifyCloning({ check, ref, namespace, hostDb, playerDb, lateDb, seedDb, denied });
    // Bundle actual application actions, replacing only the environment-owned Firebase module.
    globalThis.__gameStorageTest = { db: hostDb, appId: namespace };
    await mkdir('.firebase/validation', { recursive: true });
    await build({
        stdin: { contents: "export * from './src/services/resultHistory.js'; export * from './src/utils/packTheme.js'; export * from './src/actions/roomActions.js'; export * from './src/actions/gameActions.js'; export * from './src/actions/gameStorage.js'; export * from './src/actions/buzzerActions.js'; export * from './src/actions/scoreActions.js'; export * from './src/actions/textAnswerActions.js';", resolveDir: process.cwd() },
        bundle: true, platform: 'node', format: 'esm', external: ['firebase/firestore'],
        outfile: '.firebase/validation/actions.mjs',
        plugins: [{ name: 'emulator-config', setup(builder) {
            builder.onResolve({ filter: /(^|\/)firebase$/ }, () => ({ path: 'emulator-config', namespace: 'test' }));
            builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const { db, appId } = globalThis.__gameStorageTest; export const auth = { currentUser: { uid: "host" } };' }));
        } }]
    });
    const actions = await import(pathToFileURL(resolve('.firebase/validation/actions.mjs')));
    const event = (type, uid = 'host', details = {}) => actions.createHistoryItem({ type, actorId: uid, actorName: uid, message: type, details });
    const pack = { ownerId: 'host', isPublic: false, name: 'Initial', iconEmoji: '🧠', categories: [{ id: 'cat', name: 'Category', questions: [{ id: 'q1', text: 'Before start', answer: 'A', points: 100, isSurpriseQuestion: true }] }] };
    await setDoc(ref(hostDb, 'packs', 'pack'), pack);
    await setDoc(doc(seedDb, 'artifacts', namespace, 'users', 'admin'), { admin: true });
    const newRoom = async () => {
        const id = await actions.createRoom({
        hostId: 'host', packId: 'pack', pack, status: 'lobby', trueCompetitiveMode: false,
        players: { host: { name: 'host', score: 0, isHost: true }, player: { name: 'player', score: 0, isHost: false }, late: { name: 'late', score: 0, isHost: false } },
        questionStates: {}, activeQuestionId: null, answerRevealed: false, buzzedPlayerId: null,
        buzzTimestamp: null, buzzUnlockAt: 0, buzzAttempts: {}, incorrectBuzzedIds: [],
        history: [event('room_created')]
        });
        assert.equal((await getDocFromServer(roomRef(hostDb, id))).data().buzzerPolicyVersion, 1);
        // Keep the pre-policy scenarios as explicit compatibility coverage.
        await updateDoc(roomRef(seedDb, id), { buzzerPolicyVersion: deleteField(), buzzerRoundId: deleteField() });
        return id;
    };
    const id = await newRoom();
    await check('transaction version conflicts retry only changed rooms and remain bounded', async () => {
        const target = roomRef(hostDb, id), seed = roomRef(seedDb, id);
        const failure = Object.assign(new Error('version conflict'), { code: 'failed-precondition' });
        let attempts = 0;
        await assert.rejects(actions.runRoomTransaction(target, () => { attempts++; throw failure; }), (error) => error === failure);
        assert.equal(attempts, 1);
        const phases = [];
        attempts = 0;
        try {
            assert.equal(await actions.runRoomTransaction(target, async (_transaction, current) => {
                if (attempts++ === 0) { await updateDoc(seed, { testRetry: 1 }); throw failure; }
                return current.testRetry;
            }, (phase) => phases.push(phase)), 1);
            assert.ok(phases.includes('version_retry'));
            attempts = 0;
            await assert.rejects(actions.runRoomTransaction(target, async () => {
                await updateDoc(seed, { testRetry: ++attempts + 1 }); throw failure;
            }), (error) => error === failure);
            assert.equal(attempts, 3);
        } finally { await updateDoc(seed, { testRetry: deleteField() }); }
    });
    await check('transaction diagnostics preserve callback results and errors without writing', async () => {
        const target = roomRef(hostDb, id);
        const before = (await getDocFromServer(target)).data();
        const phases = [];
        const result = await actions.runRoomTransaction(target, (_transaction, current) => {
            assert.deepEqual(current, before);
            return 'observed';
        }, (phase) => phases.push(phase));
        assert.equal(result, 'observed');
        assert.deepEqual(phases, ['transaction_started']);
        const failure = new Error('test callback failure');
        await assert.rejects(actions.runRoomTransaction(target, () => { throw failure; }), (error) => error === failure);
        assert.deepEqual((await getDocFromServer(target)).data(), before);
    });
    const hostRoom = roomRef(hostDb, id);
    await check('room recovery: read-only transaction returns confirmed room state without changing it', async () => {
        const before = await getDocFromServer(hostRoom);
        const probe = await runTransaction(hostDb, (tx) => tx.get(hostRoom), { maxAttempts: 1 });
        assert.equal(probe.metadata.fromCache, false);
        assert.equal(probe.metadata.hasPendingWrites, false);
        assert.deepEqual(probe.data(), before.data());
        assert.deepEqual((await getDocFromServer(hostRoom)).data(), before.data());
    });
    await check('new room and invitation reservation are compact and atomic', async () => {
        const room = (await getDocFromServer(hostRoom)).data();
        assert.equal(room.dataVersion, 2);
        assert.equal(room.packVersionId, null);
        assert.equal('pack' in room || 'history' in room, false);
        assert.equal((await getDocFromServer(ref(hostDb, 'roomCodes', room.roomCode))).data().gameId, id);
        assert.equal((await getDocs(collection(hostRoom, 'history'))).size, 1);
    });
    const creation = (await getDocs(collection(hostRoom, 'history'))).docs[0];
    await check('only host can read/list history, including unrelated admin denial', async () => {
        for (const db of [playerDb, spectatorDb, adminDb]) {
            await denied(getDocFromServer(eventRef(db, id, creation.id)));
            await denied(getDocs(collection(roomRef(db, id), 'history')));
        }
    });
    await check('embedded fields, data-version downgrade and spectator writes are denied', async () => {
        for (const update of [{ pack }, { history: [] }, { dataVersion: 1 }]) await denied(updateDoc(hostRoom, update));
        await denied(setDoc(eventRef(spectatorDb, id, 'fake'), { ...event('room_created', 'spectator'), id: 'fake', recordedAt: serverTimestamp() }));
    });
    const latestPack = { ...pack, name: 'Latest', categories: [{ ...pack.categories[0], questions: [{ ...pack.categories[0].questions[0], text: 'At start' }] }] };
    latestPack.donationUrl = 'https://example.org/support?pack=1#gift';
    await updateDoc(ref(hostDb, 'packs', 'pack'), latestPack);
    await check('only a saved HTTPS donation link can enter the summary at start', async () => {
        const source = ref(hostDb, 'packs', 'pack');
        for (const donationUrl of ['http://example.org/', 'https://user@example.org/', 'https://example.org/' + 'x'.repeat(2048), 42]) {
            await denied(updateDoc(source, { donationUrl }));
        }
        await denied(updateDoc(hostRoom, { 'packSummary.donationUrl': latestPack.donationUrl }));
        for (const extra of [{}, { donationUrl: 'https://example.org/other' }]) {
            const target = ref(hostDb, 'gamePackVersions', 'wrong-link');
            const batch = writeBatch(hostDb);
            batch.set(target, { gameId: id, sourcePackId: 'pack', schemaVersion: 1, createdAt: serverTimestamp(), content: latestPack });
            batch.update(hostRoom, { status: 'playing', packVersionId: target.id, packSummary: { name: latestPack.name, iconEmoji: pack.iconEmoji, ...extra } });
            await denied(batch.commit());
        }
    });
    await check('concurrent starts pin exactly one latest immutable snapshot and event', async () => {
        const starts = await Promise.all([actions.startGame(hostRoom, { id: 'host', name: 'host' }, t), actions.startGame(hostRoom, { id: 'host', name: 'host' }, t)]);
        assert.equal(starts.filter(Boolean).length, 1);
        assert.equal((await getDocs(collection(hostRoom, 'history'))).size, 2);
        const versions = await getDocs(collection(hostDb, 'artifacts', namespace, 'public', 'data', 'gamePackVersions'));
        assert.equal(versions.size, 1);
        assert.deepEqual(versions.docs[0].data().content, latestPack);
    });
    let room = (await getDocFromServer(hostRoom)).data();
    const versionId = room.packVersionId;
    const version = ref(hostDb, 'gamePackVersions', versionId);
    await check('all roles load same snapshot; later source edits do not affect it', async () => {
        assert.equal(room.packSummary.donationUrl, latestPack.donationUrl);
        await denied(updateDoc(hostRoom, { 'packSummary.donationUrl': 'https://example.org/other' }));
        await updateDoc(ref(hostDb, 'packs', 'pack'), { name: 'Edited later', categories: [], donationUrl: deleteField() });
        for (const db of [hostDb, playerDb, spectatorDb]) assert.deepEqual((await getDocFromServer(ref(db, 'gamePackVersions', versionId))).data().content, latestPack);
        await denied(updateDoc(version, { 'content.name': 'Changed' }));
        await denied(deleteDoc(version));
        await denied(updateDoc(hostRoom, { packVersionId: 'other' }));
        await denied(updateDoc(hostRoom, { status: 'finished' }));
    });
    await check('forged or standalone snapshot creation cannot start a game', async () => {
        const pendingId = await newRoom();
        const fakeVersion = ref(hostDb, 'gamePackVersions', 'forged-version');
        const data = { gameId: pendingId, sourcePackId: 'pack', schemaVersion: 1, createdAt: serverTimestamp(), content: latestPack };
        await denied(setDoc(fakeVersion, data));
        const batch = writeBatch(hostDb);
        batch.set(fakeVersion, data);
        batch.update(roomRef(hostDb, pendingId), { status: 'playing', packVersionId: fakeVersion.id });
        await denied(batch.commit()); // Source was edited: this is no longer its current content.
        assert.equal((await getDocFromServer(roomRef(hostDb, pendingId))).data().status, 'lobby');
        assert.equal((await getDocFromServer(fakeVersion)).exists(), false);
    });
    await updateDoc(hostRoom, { status: 'playing' });
    await check('surprise draw transactions read the separated snapshot', async () => {
        assert.equal(await actions.beginSurprisePlayerDraw(hostRoom, 'q1', 'host', 'player'), true);
        room = (await getDocFromServer(hostRoom)).data();
        assert.equal(await actions.completeSurprisePlayerDraw(hostRoom, room.surprisePlayerDraw.id, 'host', event('question_picked')), true);
    });
    await updateDoc(hostRoom, { activeQuestionId: null, surpriseRound: null });
    await actions.handlePickQuestion(hostRoom, 'q1', 'host', event('question_picked'), {}, () => 1000);
    const buzz = async (db, uid, clickedAt, type) => runTransaction(db, async (transaction) => {
        const target = roomRef(db, id);
        const before = (await transaction.get(target)).data();
        await actions.updateRoomInTransaction(transaction, target, before, {
            ...(type === 'player_buzzed' ? { buzzedPlayerId: uid, buzzTimestamp: clickedAt } : {}),
            buzzAttempts: { ...before.buzzAttempts, [uid]: { clickedAt, questionId: 'q1' } },
            history: [event(type, uid, { actorName: uid, ...(type === 'player_buzzed_late' ? { playerName: 'player', deltaMs: clickedAt - before.buzzTimestamp } : {}) })]
        });
    });
    await check('accepted and late player buzzes append history without history read permission', async () => {
        await buzz(playerDb, 'player', 3100, 'player_buzzed');
        await buzz(lateDb, 'late', 3200, 'player_buzzed_late');
        await denied(getDocs(collection(roomRef(playerDb, id), 'history')));
        await denied(actions.updateRoom(roomRef(playerDb, id), { history: [event('player_buzzed', 'player', { actorName: 'player' })] }));
        await denied(actions.updateRoom(roomRef(playerDb, id), { history: [event('score_set', 'player')] }));
        await denied(buzz(lateDb, 'late', 8000, 'player_buzzed_late'));
    });
    await check('player surprise table and wheel events retain gameplay permissions', async () => {
        await updateDoc(hostRoom, { answerRevealed: true, surpriseRound: { questionId: 'q1', answererId: 'player', judgeResult: 'correct', scoringMechanic: 'table', tablePickedCellId: null, tableCells: [{ id: 'cell', value: 100, icon: '🧠' }] } });
        await actions.updateRoom(roomRef(playerDb, id), { 'players.player.score': 100, currentTurn: 'player', 'surpriseRound.tablePickedCellId': 'cell', 'surpriseRound.tablePickedBy': 'player', 'surpriseRound.tablePickedAt': 4000, 'surpriseRound.scoreAppliedAt': 4000, history: [event('surprise_table_picked', 'player', { playerName: 'player', points: 100, cellIndex: 0 })] });
        await denied(actions.updateRoom(roomRef(playerDb, id), { history: [event('surprise_table_picked', 'player', { playerName: 'player', points: 100, cellIndex: 0 })] }));
        await updateDoc(hostRoom, { surpriseRound: { questionId: 'q1', answererId: 'player', judgeResult: 'correct', wheelValues: [100, -100], rollResult: null } });
        await actions.updateRoom(roomRef(playerDb, id), { 'surpriseRound.rollResult': -100, 'surpriseRound.rolledBy': 'player', 'surpriseRound.rolledAt': 5000, 'surpriseRound.scoreAppliedAt': null, history: [event('surprise_wheel_rolled', 'player', { playerName: 'player', points: -100, questionId: 'q1' })] });
    });
    await check('host score edits and paginated history preserve all events', async () => {
        for (let i = 0; i < 55; i++) await actions.adjustScore(hostRoom, 'player', 100 + i, 1, event('score_adjusted'));
        const base = query(collection(hostRoom, 'history'), orderBy('recordedAt', 'desc'), orderBy(documentId(), 'desc'));
        const first = await getDocs(query(base, limit(50)));
        const rest = await getDocs(query(base, startAfter(first.docs.at(-1)), limit(50)));
        assert.equal(first.size, 50);
        assert.ok(rest.size > 0);
        assert.equal(new Set([...first.docs, ...rest.docs].map((item) => item.id)).size, first.size + rest.size);
        await denied(updateDoc(creation.ref, { message: 'edited' }));
        await denied(deleteDoc(creation.ref));
    });
    await check('host RPS completion records exactly one event', async () => {
        await updateDoc(hostRoom, { activeQuestionId: null });
        await actions.startHostRps(hostRoom, ['host', 'player']);
        const rps = (await getDocFromServer(hostRoom)).data().hostRps;
        await actions.submitHostRpsChoice(hostRoom, rps, 'host', 'rock');
        await actions.submitHostRpsChoice(roomRef(playerDb, id), rps, 'player', 'scissors');
        const count = (await getDocs(collection(hostRoom, 'history'))).size;
        await actions.resolveHostRpsThrow(hostRoom, { id: 'host', name: 'host' }, t);
        await actions.resolveHostRpsThrow(hostRoom, { id: 'host', name: 'host' }, t);
        assert.equal((await getDocs(collection(hostRoom, 'history'))).size, count + 1);
        const result = (await getDocFromServer(hostRoom)).data().hostRps;
        assert.equal(result.status, 'complete');
        assert.equal((await getDocFromServer(eventRef(hostDb, id, result.resultHistoryId))).data().type, 'host_rps_completed');
    });
    await check('finishing atomically removes snapshot and retains results and host history', async () => {
        const beforeCount = (await getDocs(collection(hostRoom, 'history'))).size;
        await Promise.all([actions.handleEndGame(hostRoom, event('game_finished')), actions.handleEndGame(hostRoom, event('game_finished'))]);
        assert.equal((await getDocFromServer(version)).exists(), false);
        const final = (await getDocFromServer(roomRef(spectatorDb, id))).data();
        assert.equal(final.status, 'finished');
        assert.equal(final.players.player.score, 155);
        assert.equal(final.packSummary.donationUrl, latestPack.donationUrl);
        assert.equal('history' in final || 'pack' in final, false);
        const count = (await getDocs(collection(hostRoom, 'history'))).size;
        assert.equal(count, beforeCount + 1);
        await actions.handleEndGame(hostRoom, event('game_finished'));
        assert.equal((await getDocs(collection(hostRoom, 'history'))).size, count);
        await denied(setDoc(version, { gameId: id, content: latestPack }));
    });
    await check('missing or invalid source leaves lobby unchanged without orphan snapshot', async () => {
        const invalidId = await newRoom();
        await updateDoc(ref(hostDb, 'packs', 'pack'), { categories: null });
        await assert.rejects(actions.startGame(roomRef(hostDb, invalidId), { id: 'host', name: 'host' }, t));
        await deleteDoc(ref(hostDb, 'packs', 'pack'));
        assert.equal((await getDocFromServer(hostRoom)).data().packSummary.donationUrl, latestPack.donationUrl);
        await assert.rejects(actions.startGame(roomRef(hostDb, invalidId), { id: 'host', name: 'host' }, t));
        assert.equal((await getDocFromServer(roomRef(hostDb, invalidId))).data().status, 'lobby');
        assert.equal((await getDocs(collection(hostDb, 'artifacts', namespace, 'public', 'data', 'gamePackVersions'))).size, 0);
    });
    await check('legacy room history and pack remain compatible', async () => {
        const legacy = roomRef(hostDb, '123456');
        await setDoc(roomRef(seedDb, '123456'), { hostId: 'host', status: 'playing', pack, players: { host: { isHost: true }, player: { score: 0 } }, history: [] });
        await actions.adjustScore(legacy, 'player', 0, 100, event('score_adjusted'));
        const old = (await getDocFromServer(legacy)).data();
        assert.equal(old.history.length, 1);
        assert.deepEqual(old.pack, pack);
        await actions.handleEndGame(legacy, event('game_finished'));
        assert.equal((await getDocFromServer(legacy)).data().history.length, 2);
    });
    await check('revoked public-pack access prevents start without changing the lobby', async () => {
        await setDoc(ref(seedDb, 'packs', 'pack'), { ...pack, ownerId: 'author', isPublic: true, donationUrl: latestPack.donationUrl });
        const publicRoom = roomRef(hostDb, await newRoom());
        await actions.startGame(publicRoom, { id: 'host', name: 'host' }, t);
        assert.equal((await getDocFromServer(publicRoom)).data().packSummary.donationUrl, latestPack.donationUrl);
        await actions.handleEndGame(publicRoom, event('game_finished'));
        const pendingId = await newRoom();
        await updateDoc(ref(seedDb, 'packs', 'pack'), { isPublic: false });
        await denied(actions.startGame(roomRef(hostDb, pendingId), { id: 'host', name: 'host' }, t));
        assert.equal((await getDocFromServer(roomRef(hostDb, pendingId))).data().status, 'lobby');
    });
    await check('theme IDs, balanced avatars, and rejoining', async () => {
        assert.equal(actions.normalizeThemeId('unknown'), 'default');
        assert.equal(actions.normalizeThemeId(undefined), 'default');
        for (const themeId of ['halloween', 'music', 'cosmic', 'cinema', 'winter', 'arcade']) {
            assert.equal(actions.normalizeThemeId(themeId), themeId);
            const pool = actions.getPackTheme(themeId).avatars;
            assert.equal(new Set(pool).size, pool.length);
            const players = { host: { isHost: true, avatar: '👑' } };
            for (let index = 0; index < 30; index++) {
                const uid = 'theme-player-' + index;
                players[uid] = { avatar: actions.choosePlayerAvatar(players, uid, themeId, () => 0) };
                if (index === pool.length - 1) assert.equal(new Set(Object.values(players).filter(p => !p.isHost).map(p => p.avatar)).size, pool.length);
            }
            const counts = pool.map(a => Object.values(players).filter(p => p.avatar === a).length);
            assert.equal(Math.max(...counts), Math.ceil(30 / pool.length));
            assert.equal(actions.choosePlayerAvatar(players, 'theme-player-0', themeId), players['theme-player-0'].avatar);
            const vacated = players['theme-player-10'].avatar;
            delete players['theme-player-10'];
            assert.equal(actions.choosePlayerAvatar(players, 'replacement', themeId, () => 0), vacated);
        }
    });
    await check('theme snapshot, pack persistence, immutable room theme, and legacy compatibility', async () => {
        for (const themeId of ['halloween', 'music', 'cosmic', 'cinema', 'winter', 'arcade']) {
            await setDoc(ref(seedDb, 'packs', 'pack'), { ...pack, themeId: themeId });
            const themedId = await newRoom();
            const themedRoom = roomRef(hostDb, themedId);
            assert.equal((await getDocFromServer(themedRoom)).data().themeId, themeId);
            await updateDoc(roomRef(seedDb, themedId), { players: { host: { name: 'host', score: 0, isHost: true, avatar: '👑' } } });
            for (let batch = 0; batch < 10; batch++) {
                await Promise.all(Array.from({ length: 3 }, async (_, offset) => {
                    const uid = 'theme-' + (batch * 3 + offset);
                    const db = client(uid);
                    const target = roomRef(db, themedId);
                    await runTransaction(db, async transaction => {
                        const room = (await transaction.get(target)).data();
                        assert.ok(Object.keys(room.players).length < 31);
                        transaction.update(target, { ['players.' + uid]: { name: uid, isHost: false, score: 0, avatar: actions.choosePlayerAvatar(room.players, uid, room.themeId) } });
                    });
                }));
            }
            const joined = (await getDocFromServer(themedRoom)).data().players;
            assert.equal(Object.keys(joined).length, 31);
            await denied(updateDoc(roomRef(playerDb, themedId), { 'players.player': { name: 'extra', isHost: false, score: 0 } }));
            await updateDoc(roomRef(client('theme-0'), themedId), { 'players.theme-0.name': 'Returning' });
            const avatarCounts = actions.getPackTheme(themeId).avatars.map(a => Object.values(joined).filter(p => p.avatar === a).length);
            assert.equal(Math.min(...avatarCounts), Math.floor(30 / avatarCounts.length));
            assert.equal(Math.max(...avatarCounts), Math.ceil(30 / avatarCounts.length));
            await denied(updateDoc(themedRoom, { themeId: 'default' }));
            await denied(updateDoc(roomRef(playerDb, themedId), { themeId: 'default' }));
            await denied(updateDoc(themedRoom, { themeId: deleteField() }));
            await denied(updateDoc(ref(hostDb, 'packs', 'pack'), { themeId: 'invalid' }));
            await updateDoc(ref(hostDb, 'packs', 'pack'), { prize: {}, themeId: 'default' });
            await actions.startGame(themedRoom, { id: 'host', name: 'host' }, t);
            assert.equal((await getDocFromServer(themedRoom)).data().themeId, themeId);
            await updateDoc(ref(hostDb, 'packs', 'pack'), { themeId: themeId, name: 'Edited source' });
            await actions.handleEndGame(themedRoom, event('game_finished'));
            assert.equal((await getDocFromServer(themedRoom)).data().themeId, themeId);
            await setDoc(ref(hostDb, 'packs', 'pack'), pack);
            const legacyId = await newRoom();
            assert.equal((await getDocFromServer(roomRef(hostDb, legacyId))).data().themeId, 'default');
            await updateDoc(roomRef(seedDb, legacyId), { themeId: deleteField() });
            await denied(updateDoc(roomRef(hostDb, legacyId), { themeId: themeId }));
        }
    });
    await check('transaction pack reads: one fetch per path and attempt; legacy packs do not fetch', async () => {
        let reads = 0;
        const transaction = () => ({ get: async () => {
            reads++; return { exists: () => true, data: () => ({ content: { name: 'Frozen' } }) };
        } });
        const tx = transaction(), target = roomRef(hostDb, 'memo-test');
        const room = { dataVersion: 2, packVersionId: 'memo-version' };
        await Promise.all([actions.readRoomPack(tx, target, room), actions.readRoomPack(tx, target, room)]);
        assert.equal(reads, 1);
        await actions.readRoomPack(transaction(), target, room); assert.equal(reads, 2);
        await actions.readRoomPack(tx, target, { ...room, packVersionId: 'other-version' }); assert.equal(reads, 3);
        assert.deepEqual(await actions.readRoomPack(tx, target, { pack: { name: 'Legacy' } }), { name: 'Legacy' });
        assert.equal(reads, 3);
    });
    await check('history loading: paged scores reuse checkpoints; profile best awards retain old winners and timestamp ties', async () => {
        const gameId = 'incremental-results';
        const batch = writeBatch(seedDb);
        for (let index = 0; index < 205; index++) {
            batch.set(doc(roomRef(seedDb, gameId), 'recapScores', String(index)), { sequence: index + 1, playerId: 'host', after: index });
            batch.set(doc(seedDb, 'artifacts', namespace, 'users', 'host', 'gameAchievements', String(index).padStart(3, '0')), {
                completedAt: Timestamp.fromMillis(1000 + index), awards: [{ id: 'correct', value: 205 - index }] });
        }
        await batch.commit();
        assert.equal((await actions.loadRecapScores(gameId, 100)).length, 100);
        assert.equal((await actions.loadRecapScores(gameId, 205)).length, 205);
        assert.equal((await actions.loadRecapScores(gameId, 205)).length, 205);
        let records = await actions.loadProfileAchievements('host');
        assert.equal(records.length, 1); assert.equal(records[0].gameId, '000');
        await setDoc(doc(seedDb, 'artifacts', namespace, 'users', 'host', 'gameAchievements', 'same-time'), {
            completedAt: Timestamp.fromMillis(1204), awards: [{ id: 'closestLate', value: 10 }] });
        records = await actions.loadProfileAchievements('host');
        assert.deepEqual(records.map((r) => r.gameId).sort(), ['000', 'same-time']);
        await setDoc(doc(seedDb, 'artifacts', namespace, 'users', 'host', 'gameAchievements', 'newer'), {
            completedAt: Timestamp.fromMillis(1205), awards: [{ id: 'correct', value: 205 }, { id: 'closestLate', value: 5 }] });
        records = await actions.loadProfileAchievements('host');
        assert.equal(records.length, 1); assert.equal(records[0].gameId, 'newer');
        actions.clearResultHistoryCache();
    });
    await verifyRoomSubscription(check);
    await verifyScoreEdits({ actions, check, denied, hostDb, playerDb, spectatorDb, seedDb, ref, roomRef, event, t });
    await verifyGameRecap({ actions, check, denied, hostDb, playerDb, lateDb, spectatorDb, adminDb, seedDb, namespace, ref, roomRef, event, t });
    await verifyBuzzer({ actions, check, denied, hostDb, playerDb, lateDb, spectatorDb, seedDb, namespace, ref, roomRef, event, t, client });
    await verifyWheel({ actions, check, denied, hostDb, playerDb, spectatorDb, seedDb, ref, roomRef, event, t, client });
    await verifyPackRounds({ actions, check, denied, hostDb, playerDb, spectatorDb, seedDb, ref, roomRef, event, t, client });
    await verifyMediaStops({ actions, check, denied, hostDb, playerDb, spectatorDb, seedDb, ref, roomRef, event, t });
    await verifyTextAnswers({ actions, check, denied, hostDb, playerDb, spectatorDb, adminDb, seedDb, ref, roomRef, event, t, client });
    console.log(`${checks} scenario groups passed. Namespace: ${namespace}`);
} finally {
    await Promise.all(clients.map(async ({ db, app }) => { await terminate(db); await deleteApp(app); }));
    delete globalThis.__gameStorageTest;
}
