import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../imagekit-auth-worker/worker.js';

test('Worker verifies saved pack usage and shared registry before calling ImageKit', async (t) => {
    const media = { fileId: 'file', packId: 'original', filePath: '/TeamQuiz/original-photo',
        questionId: 'q', slot: 'questionMedia' };
    const env = { FIREBASE_PROJECT_ID: 'demo-game-storage', IMAGEKIT_PRIVATE_KEY: 'test' };
    const token = 'test.' + btoa(JSON.stringify({ sub: 'alice' })) + '.test';
    const attempt = () => worker.fetch(new Request('https://worker.example', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token },
        body: JSON.stringify({ appId: 'test', action: 'delete', media })
    }), env);
    const string = (stringValue) => ({ stringValue });
    const fields = { ownerId: string('alice') };
    let calls = 0;
    let registry = { members: { mapValue: { fields: { copy: string('bob') } } },
        originalPackId: string('original'), cleanupOwner: string('alice'), status: string('pending') };
    let status = 200;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        if (url.includes('/packs/')) return Response.json({ fields });
        if (url.includes('/sharedMedia/')) return Response.json(registry ? { fields: registry } :
            { error: { status: 'NOT_FOUND' } }, { status });
        calls++;
        if (options.method === 'DELETE') return Response.json({});
        return Response.json({ filePath: media.filePath });
    });
    assert.equal((await attempt()).status, 400);
    registry.members.mapValue = {};
    fields.prize = { mapValue: { fields: { hiddenMedia: { mapValue: { fields: { fileId: string('file') } } } } } };
    assert.equal((await attempt()).status, 400);
    delete fields.prize;
    status = 403;
    assert.equal((await attempt()).status, 400);
    assert.equal(calls, 0);
    status = 200;
    assert.equal((await attempt()).status, 200);
    registry = null;
    status = 404;
    assert.equal((await attempt()).status, 200);
    assert.equal(calls, 4);
});
