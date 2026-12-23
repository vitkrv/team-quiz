import assert from 'node:assert/strict';
import { doc, getDoc, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { createStore } from '../pack-stats-worker/firestore.js';
import { browse, finish, gameStatus, like, recover, RequestError } from '../pack-stats-worker/statistics.js';
import worker, { route } from '../pack-stats-worker/worker.js';
import { importGames } from './import-pack-stats.mjs';

export async function verifyPackStats({ endpoint, namespace, check, seedDb, hostDb, denied }) {
    const ns = namespace + '-stats';
    const store = createStore('demo-game-storage', ns, async () => 'owner', 'http://' + endpoint);
    const ref = (path, db = seedDb) => doc(db, 'artifacts', ns, 'public', 'data', ...path.split('/'));
    const seed = async (id, score, extra = {}) => {
        await setDoc(ref('rooms/' + id), {
            hostId: 'host', packId: 'pack', dataVersion: 2, roomCode: '999999', status: 'finished',
            players: { host: { isHost: true, score: 10000 }, player: { isHost: false, name: 'Іра', score } },
            questionStates: { first: 'done' }, ...extra
        });
        await setDoc(ref('rooms/' + id + '/recap/summary'), { completedAt: Timestamp.fromMillis(1000), finalized: true });
    };
    const totals = async () => (await getDoc(ref('packStats/pack'))).data();
    const forbidden = error => error instanceof RequestError && error.status === 403;
    await check('pack statistics: client isolation, authentication and private pack access', async () => {
        await setDoc(ref('packs/pack'), { ownerId: 'host', isPublic: true });
        await seed('gameA', 40);
        await seed('gameB', 70);
        await seed('gameC', 200, { questionStates: { a: 'done', b: 'available' } });
        for (const path of ['packStats/pack', 'packStatsGames/gameA', 'packStats/pack/likes/host', 'packStatsJobs/import']) {
            await denied(setDoc(ref(path, hostDb), { plays: 7 }));
            await denied(getDoc(ref(path, hostDb)));
        }
        await assert.rejects(finish(store, 'gameA', { hostUid: 'player' }), forbidden);
        await assert.rejects(gameStatus(store, 'gameA', 'spectator'), forbidden);
        const request = new Request('https://example.invalid/v1/games/gameA/status', {
            headers: { Origin: 'https://quiz.invalid', 'X-App-Namespace': ns }
        });
        const env = { ALLOWED_ORIGINS: 'https://quiz.invalid', APP_NAMESPACE: ns, ENABLED: 'true' };
        assert.equal((await worker.fetch(request, env)).status, 401);
        await assert.rejects(route(new Request('https://example.invalid/v1/games/gameA/finish',
            { method: 'POST', body: '{"score":9999}' }), store, 'host'), { status: 400 });
    });
    await check('pack statistics: concurrent finishes, recovery, likes and authorization', async () => {
        await Promise.all([finish(store, 'gameA'), finish(store, 'gameA'), finish(store, 'gameB')]);
        assert.equal((await totals()).plays, 2);
        assert.equal((await totals()).record.score, 70);
        await Promise.all([like(store, 'gameA', 'player', true), like(store, 'gameB', 'player', true),
            like(store, 'gameA', 'host', true), finish(store, 'gameC')]);
        assert.equal((await totals()).likes, 2);
        assert.equal((await totals()).plays, 3);
        assert.equal((await gameStatus(store, 'gameC', 'player')).liked, true);
        assert.equal((await gameStatus(store, 'gameC', 'player')).record, null);
        await assert.rejects(like(store, 'gameA', 'stranger', true), forbidden);
        await like(store, 'gameC', 'player', false);
        await like(store, 'gameA', 'player', false);
        assert.equal((await totals()).likes, 1);
        assert.deepEqual(await browse(store, ['pack'], 'player'), {
            pack: { plays: 3, likes: 1, record: { name: 'Іра', score: 70 } }
        });
        await updateDoc(ref('packs/pack'), { isPublic: false });
        assert.deepEqual(await browse(store, ['pack'], 'player'), {});
        assert.equal((await browse(store, ['pack'], 'host')).pack.likes, 1);
        await seed('gameD', 120);
        for (let i = 0; i < 4; i++) await recover(store, 2);
        assert.equal((await totals()).plays, 4);
        assert.equal((await totals()).record.score, 120);
    });
    await check('pack statistics: historical preview, interruption, resume and duplicate import', async () => {
        await seed('123456', 300, { dataVersion: 1, pack: { categories: [{ questions: [{ id: 'first' }] }] } });
        const preview = await importGames(store, { pageSize: 2 });
        assert.equal(preview.plays, 5);
        assert.equal(preview.candidates, 4);
        assert.equal((await totals()).plays, 4);
        assert.equal((await getDoc(ref('packStatsJobs/import'))).exists(), false);
        await assert.rejects(importGames(store, { apply: true, pageSize: 2, onPage: () => { throw new Error('paused'); } }), /paused/);
        await importGames(store, { apply: true, resume: true, pageSize: 2 });
        const replay = await importGames(store, { apply: true });
        assert.equal(replay.processed, 0);
        assert.equal(replay.packs[0].matches, true);
        assert.equal((await totals()).plays, 5);
        assert.equal((await totals()).likes, 1);
        assert.equal((await totals()).record.score, 300);
        assert.equal((await gameStatus(store, '123456', 'player')).record, null);
    });
    await check('pack statistics: live route, private lobby, isolation, ineligible games and deletion', async () => {
        const request = (path, method = 'GET', body) => new Request('https://example.invalid/v1/games/' + path,
            { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
        await seed('lobby', 0, { status: 'lobby' });
        assert.equal((await route(request('lobby/status'), store, 'player')).record.score, 300);
        assert.deepEqual(await route(request('lobby/record'), store, 'spectator'), { record: null });
        await assert.rejects(route(request('lobby/like', 'PUT', { liked: true }), store, 'player'), { status: 409 });
        await seed('empty', 0, { questionStates: {} });
        assert.deepEqual(await route(request('empty/finish', 'POST'), store, 'host'), { eligible: false });
        await seed('winning', 700);
        assert.deepEqual(await route(request('winning/record'), store, 'spectator'), { pending: true });
        const result = await route(request('winning/finish', 'POST'), store, 'host');
        assert.deepEqual(result.record, { score: 700, previousScore: 300 });
        assert.deepEqual(await route(request('winning/record'), store, 'spectator'), { record: result.record });
        await assert.rejects(route(request('winning/like', 'PUT', { liked: true }), store, 'spectator'), forbidden);
        await assert.rejects(route(request('winning/finish', 'POST'), store, 'spectator'), forbidden);
        assert.deepEqual(await route(request('winning/finish', 'POST'), store, 'host'), result);
        await assert.rejects(route(request('winning/like', 'PUT', { liked: true, uid: 'other' }), store, 'player'), { status: 400 });
        await route(request('winning/like', 'PUT', { liked: true }), store, 'player');
        assert.equal((await totals()).likes, 2);
        await updateDoc(ref('packs/pack'), { deleting: true });
        assert.deepEqual(await route(request('winning/record'), store, 'spectator'), { record: null });
        assert.deepEqual(await browse(store, ['pack'], 'host'), {});
        await assert.rejects(like(store, 'winning', 'player', true), { status: 409 });
        const other = createStore('demo-game-storage', ns + '-other', async () => 'owner', 'http://' + endpoint);
        assert.equal((await recover(other)).processed, 0);
        assert.equal((await totals()).plays, 6);
    });
}
