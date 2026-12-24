import assert from 'node:assert/strict';
import { deleteField, doc, getDocFromServer, setDoc, updateDoc } from 'firebase/firestore';
import { clonePack, savePack, removePack } from '../src/services/packCloning.js';

export async function verifyCloning({ check, ref, namespace, hostDb, playerDb, lateDb, seedDb, denied }) {
    const pack = (db, id) => ref(db, 'packs', id);
    const profile = (db, id) => doc(db, 'artifacts', namespace, 'users', id);
    const record = (id, db = seedDb) => ref(db, 'sharedMedia', id);
    const read = async (r) => (await getDocFromServer(r)).data();
    const alice = pack(hostDb, 'original');
    const bob = pack(playerDb, 'copy');
    const user = { uid: 'player' };
    const media = (fileId) => ({ fileId, filePath: '/TeamQuiz/original-' + fileId, packId: 'original' });
    const categories = (...items) => [{ questions: items.map((questionMedia) => ({ questionMedia })) }];
    const original = { ownerId: 'host', name: 'Original', isPublic: true, donationUrl: 'https://example.org/original',
        categories: categories(media('one'), media('one')), prize: { hiddenMedia: media('two') } };
    const deleted = [];
    const remove = async (item) => deleted.push(item.fileId);
    const clone = () => clonePack(pack(playerDb, 'original'), bob, user);
    await check('cloning requires a protected flag and a public foreign source', async () => {
        await setDoc(alice, original);
        await denied(setDoc(profile(playerDb, 'player'), { canClonePacks: true }));
        await denied(clone());
        await setDoc(profile(seedDb, 'player'), { canClonePacks: true });
        await updateDoc(alice, { isPublic: false });
        await denied(clone());
        await updateDoc(alice, { isPublic: true });
    });
    await check('independent private clone, idempotent retry and protected membership', async () => {
        const copy = await clone();
        assert.equal(copy.isPublic, false);
        assert.equal(copy.ownerId, 'player');
        assert.equal(copy.donationUrl, original.donationUrl);
        await updateDoc(bob, { donationUrl: 'https://example.org/copy' });
        assert.equal((await clone()).donationUrl, 'https://example.org/copy');
        await updateDoc(bob, { donationUrl: deleteField() });
        assert.equal('donationUrl' in await read(bob), false);
        assert.equal((await clone()).id, copy.id);
        assert.deepEqual(await read(alice), original);
        assert.deepEqual((await read(record('one'))).members, { original: 'host', copy: 'player' });
        await denied(updateDoc(record('one', playerDb), { changedPackId: 'original', members: { copy: 'player' } }));
        await denied(updateDoc(pack(playerDb, 'original'), { name: 'wrong' }));
        await denied(read(pack(hostDb, 'copy')));
    });
    await check('published clone can be cloned, revoked owner can still detach, last clone is manual', async () => {
        await savePack(bob, { isPublic: true, categories: categories(media('one')) }, 0, remove);
        await setDoc(profile(seedDb, 'late'), { canClonePacks: true });
        const third = pack(lateDb, 'third');
        await clonePack(pack(lateDb, 'copy'), third, { uid: 'late' });
        await setDoc(profile(seedDb, 'late'), { canClonePacks: false });
        await removePack(alice, await read(alice), remove);
        await removePack(bob, await read(bob), remove);
        assert.deepEqual((await read(record('two'))).members, { third: 'late' });
        await removePack(third, await read(third), remove);
        assert.equal((await read(record('one'))).status, 'manual');
        assert.deepEqual(deleted, []);
    });
    await check('clone first, repeated references, stale saves and failed original cleanup', async () => {
        await setDoc(alice, { ...original, categories: categories(media('a'), media('a')), prize: { revealedMedia: media('b') } });
        await clone();
        await removePack(bob, await read(bob), remove);
        await savePack(alice, { categories: categories(media('a')) }, 0, remove);
        await assert.rejects(savePack(alice, { categories: [] }, 0, remove));
        assert.deepEqual(deleted, []);
        await savePack(alice, { categories: [] }, 1, remove);
        assert.deepEqual(deleted, ['a']);
        assert.equal(await read(record('a')), undefined);
        await removePack(alice, await read(alice), async () => { throw new Error('offline'); });
        assert.equal((await read(record('b'))).status, 'failed');
        assert.equal(await read(alice), undefined);
    });
    await check('self-cloning and revoked permissions fail, text-only copies need no registry', async () => {
        const source = pack(playerDb, 'text');
        await setDoc(source, { name: 'No files', isPublic: true, ownerId: 'player', rounds: [] });
        await assert.rejects(clonePack(source, pack(playerDb, 'self'), user));
        const copy = () => clonePack(pack(lateDb, 'text'), pack(lateDb, 'text-copy'), { uid: 'late' });
        await denied(copy());
        await setDoc(profile(seedDb, 'late'), { canClonePacks: true });
        assert.equal((await copy()).isPublic, false);
        assert.equal('donationUrl' in await copy(), false);
    });
    await check('large clone and whole pack release with 100 distinct files', async () => {
        const items = Array.from({ length: 100 }, (_, i) => media('large-' + i));
        await setDoc(alice, { ...original, categories: categories(...items), prize: null });
        await clone();
        await removePack(bob, await read(bob), remove);
        assert.deepEqual((await read(record('large-99'))).members, { original: 'host' });
    });
    await check('replacement belongs to the clone and can be deleted with it', async () => {
        const src = pack(hostDb, 'replace');
        const sourceMedia = { ...media('rep'), packId: 'replace' };
        await setDoc(src, { ...original, categories: categories(sourceMedia), prize: null });
        const target = pack(playerDb, 'replacement');
        await clonePack(pack(playerDb, 'replace'), target, user);
        const replacement = { ...media('new'), packId: target.id };
        await savePack(target, { categories: categories(replacement) }, 0, remove);
        assert.deepEqual((await read(record('rep'))).members, { replace: 'host' });
        assert.equal(await read(record('new')), undefined);
        await removePack(target, await read(target), remove);
        assert.equal(deleted.at(-1), 'new');
        assert.equal(await read(target), undefined);
        assert.deepEqual((await read(src)).categories, categories(sourceMedia));
    });
    await check('racing a first clone against removal cannot leave a broken copy', async () => {
        const src = pack(hostDb, 'race');
        const item = { ...media('concurrent'), packId: src.id };
        await setDoc(src, { ...original, categories: categories(item), prize: null });
        const target = pack(playerDb, 'concurrent-copy');
        const [copy] = await Promise.all([
            clonePack(pack(playerDb, src.id), target, user),
            savePack(src, { categories: [] }, 0, remove)
        ]);
        const retained = copy.categories.length > 0;
        assert.equal(deleted.includes(item.fileId), !retained);
        if (retained) assert.deepEqual((await read(record(item.fileId))).members, { [target.id]: user.uid });
        else assert.equal(await read(record(item.fileId)), undefined);
    });
}
