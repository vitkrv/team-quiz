import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { route } from '../pack-stats-worker/worker.js';

test('finish accepts a zero-byte POST stream and returns the same record to both roles', async () => {
    const documents = {
        'rooms/game': { hostId: 'host', status: 'finished', packId: 'pack', players: { player: { isHost: false } } },
        'packStatsGames/game': { play: true, packId: 'pack', improved: true, score: 5100, previousScore: 1400 },
        'packs/pack': { ownerId: 'host' }
    };
    const store = { read: async paths => paths.map(path => ({ data: documents[path] })) };
    const url = 'https://worker.invalid/v1/games/game/';
    const post = body => new Request(url + 'finish', { method: 'POST', body });
    const streamed = post('');
    assert.ok(streamed.body);
    const host = await route(streamed, store, 'host');
    assert.deepEqual(host, { eligible: true, liked: false, record: { score: 5100, previousScore: 1400 } });
    assert.deepEqual(await route(post(), store, 'host'), host);
    assert.deepEqual(await route(new Request(url + 'status'), store, 'player'), host);
    await assert.rejects(route(post('{}'), store, 'host'), { status: 400 });
    await assert.rejects(route(post(''), store, 'player'), { status: 403 });
});

test('spectator record route returns only the finished game score pair and never authorizes a vote', async () => {
    const room = { status: 'finished', packId: 'pack', hostId: 'host' };
    const entry = { play: true, packId: 'pack', improved: true, score: 5100, previousScore: null };
    const documents = { 'rooms/game': room, 'packStatsGames/game': entry, 'packs/pack': { ownerId: 'host' } };
    const store = { read: async paths => paths.map(path => ({ data: documents[path] })) };
    const url = 'https://worker.invalid/v1/games/game/';
    const read = () => route(new Request(url + 'record'), store, 'spectator');
    assert.deepEqual(await read(), { record: { score: 5100, previousScore: null } });
    await assert.rejects(route(new Request(url + 'status'), store, 'spectator'), { status: 403 });
    await assert.rejects(route(new Request(url + 'record', { method: 'POST' }), store, 'spectator'), { status: 405 });
    await assert.rejects(route(new Request(url + 'like', { method: 'PUT',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ liked: true })
    }), store, 'spectator'), { status: 403 });
    for (const change of [{ improved: false }, { imported: true }, { play: false }, { packId: 'other' }]) {
        documents['packStatsGames/game'] = { ...entry, ...change };
        assert.deepEqual(await read(), { record: null });
    }
    delete documents['packStatsGames/game'];
    assert.deepEqual(await read(), { pending: true });
    room.status = 'playing';
    assert.deepEqual(await read(), { record: null });
});

const env = {
    ALLOWED_ORIGINS: 'https://quiz.invalid, http://localhost:5173',
    APP_NAMESPACE: 'test-quiz',
    FIREBASE_PROJECT_ID: 'demo-game-storage',
    ENABLED: 'true'
};
const request = (origin = 'https://quiz.invalid', method = 'GET') => new Request('https://worker.invalid/v1/games/test/status', {
    method, headers: { Origin: origin, 'X-App-Namespace': env.APP_NAMESPACE }
});

test('missing or disabled switch prevents both API access and scheduled work', async () => {
    for (const ENABLED of [undefined, 'false', 'TRUE']) {
        const config = { ...env, ENABLED };
        assert.equal((await worker.fetch(request(), config)).status, 503);
        await worker.scheduled({}, config);
    }
});

test('only exact HTTPS or loopback development origins pass preflight', async () => {
    for (const origin of ['https://quiz.invalid', 'http://localhost:5173']) {
        const response = await worker.fetch(request(origin, 'OPTIONS'), env);
        assert.equal(response.status, 204);
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    }
    for (const ALLOWED_ORIGINS of [undefined, 'null', '*', 'http://quiz.invalid', 'https://quiz.invalid/path']) {
        const response = await worker.fetch(request(ALLOWED_ORIGINS, 'OPTIONS'), { ...env, ALLOWED_ORIGINS });
        assert.equal(response.status, 403);
    }
    assert.equal((await worker.fetch(request('https://unlisted.invalid'), env)).status, 403);
    assert.equal((await worker.fetch(request(), env)).status, 401);
});

test('recovery rejects invalid secrets before network access and keeps raw values out of errors', async t => {
    const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request'); });
    for (const key of ['FIREBASE_PROJECT_ID', 'APP_NAMESPACE', 'ALLOWED_ORIGINS']) {
        await assert.rejects(worker.scheduled({}, { ...env, [key]: undefined }), /Invalid statistics Worker configuration/);
    }
    for (const SERVICE_ACCOUNT_JSON of [undefined, 'sensitive-broken-json']) {
        await assert.rejects(worker.scheduled({}, { ...env, SERVICE_ACCOUNT_JSON }), { message: 'Invalid SERVICE_ACCOUNT_JSON' });
    }
    const account = { type: 'service_account', project_id: 'other-project', client_email: 'test@example.invalid',
        private_key: '-----BEGIN PRIVATE KEY-----' };
    for (const SERVICE_ACCOUNT_JSON of ['{}', JSON.stringify(account)]) {
        await assert.rejects(worker.scheduled({}, { ...env, SERVICE_ACCOUNT_JSON }), /Invalid or mismatched service account/);
    }
    assert.equal(network.mock.callCount(), 0);
});
