import { deleteDoc, doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getPackMedia } from '../utils/packRounds.js';

const registry = (pack, id) => doc(pack.parent.parent, 'sharedMedia', id);
const files = (pack) => new Map(getPackMedia(pack)
    .filter((item) => item.provider !== 'external')
    .map((item) => [item.fileId, item]));

function requireValid(valid) {
    if (!valid) throw Object.assign(new Error('Pack changed. Reload before continuing.'), { messageKey: 'packChanged' });
}

export function clonePack(source, destination, user) {
    return runTransaction(source.firestore, async (tx) => {
        const existing = await tx.get(destination);
        if (existing.exists()) {
            requireValid(existing.data().cloneSourceId === source.id && existing.data().ownerId === user.uid);
            return { ...existing.data(), id: destination.id };
        }
        const pack = (await tx.get(source)).data();
        requireValid(pack?.isPublic === true && pack.ownerId !== user.uid && !pack.deleting);
        const media = [...files(pack).values()];
        const records = await Promise.all(media.map((item) => tx.get(registry(source, item.fileId))));
        const now = Date.now();
        const copy = {
            ownerId: user.uid, ownerEmail: user.email || null, isPublic: false,
            createdAt: now, updatedAt: now, cloneSourceId: source.id
        };
        for (const key of ['name', 'iconEmoji', 'themeId', 'donationUrl', 'surpriseScoringMechanic', 'prize', 'rounds', 'categories']) {
            if (Object.hasOwn(pack, key)) copy[key] = pack[key];
        }
        tx.set(destination, copy);
        records.forEach((snap, index) => {
            const item = media[index];
            const data = snap.data() || {
                originalPackId: source.id, filePath: item.filePath,
                members: { [source.id]: pack.ownerId }, status: 'active'
            };
            requireValid(data.status === 'active' && data.members[source.id] === pack.ownerId
                && data.originalPackId === item.packId && data.filePath === item.filePath);
            tx.set(snap.ref, {
                ...data, members: { ...data.members, [destination.id]: user.uid },
                changedPackId: destination.id, updatedAt: serverTimestamp()
            });
        });
        return { ...copy, id: destination.id };
    });
}

// Compare the committed pack with its replacement, including repeated and cross-slot uses.
// All reads precede writes so a concurrent first clone forces this transaction to retry.
export async function savePack(ref, patch, expectedRevision, removeFile) {
    const result = await runTransaction(ref.firestore, async (tx) => {
        const pack = (await tx.get(ref)).data();
        requireValid(pack && (pack.mediaRevision || 0) === expectedRevision && !pack.deleting);
        const revision = expectedRevision + 1;
        const before = files(pack);
        const after = patch ? files({ ...pack, ...patch }) : new Map();
        for (const [id, item] of after) {
            requireValid(before.has(id) || item.packId === ref.id);
        }
        const removed = [...before.values()].filter((item) => !after.has(item.fileId));
        const records = await Promise.all(removed.map((item) => tx.get(registry(ref, item.fileId))));
        const cleanup = [];
        records.forEach((snap, index) => {
            const item = removed[index];
            if (!snap.exists()) {
                requireValid(item.packId === ref.id);
                cleanup.push({ item });
                return;
            }
            const data = snap.data();
            requireValid(data.status === 'active' && data.members[ref.id] === pack.ownerId);
            const members = { ...data.members };
            delete members[ref.id];
            const last = !Object.keys(members).length;
            const manual = last && data.originalPackId !== ref.id;
            tx.update(snap.ref, {
                members, changedPackId: ref.id, updatedAt: serverTimestamp(),
                status: manual ? 'manual' : last ? 'pending' : 'active',
                ...(last && { cleanupOwner: pack.ownerId, reason: manual ? 'last-use-in-clone' : 'awaiting-delete' })
            });
            if (last && !manual) cleanup.push({ item, record: snap.ref });
        });
        if (patch) tx.update(ref, { ...patch, mediaRevision: revision });
        else if (!cleanup.length) tx.delete(ref);
        else {
            // Retain ownership for the Worker until it has checked the detached files.
            tx.set(ref, { ownerId: pack.ownerId, name: pack.name || '', isPublic: false,
                ...(pack.cloneSourceId && { cloneSourceId: pack.cloneSourceId }),
                deleting: true, mediaRevision: revision, pendingFiles: cleanup.filter(({ record }) => !record).map(({ item }) => item) });
        }
        return { revision, cleanup };
    });
    await finishCleanup(ref, result.cleanup, removeFile, !patch);
    return result.revision;
}

async function finishCleanup(ref, cleanup, removeFile, deleting) {
    // Never roll back a saved edit when physical cleanup fails.
    for (const { item, record } of cleanup) {
        try {
            await removeFile(item, { requireConfigured: true });
            if (record) await deleteDoc(record);
        } catch (error) {
            if (record) {
                await updateDoc(record, { status: 'failed', updatedAt: serverTimestamp(),
                    reason: error.messageKey || 'delete-failed' }).catch(() => {
                    // The durable pending record remains available for manual inspection.
                });
            } else if (deleting) throw error;
            else console.warn('Media cleanup failed', item.fileId, error);
        }
    }
    if (deleting && cleanup.length) await deleteDoc(ref);
}

export async function removePack(ref, pack, removeFile) {
    if (!pack.deleting) return savePack(ref, null, pack.mediaRevision || 0, removeFile);
    // Resume an interrupted whole-pack deletion. Shared pending files stay with the admin.
    const cleanup = pack.pendingFiles.map((item) => ({ item }));
    if (!cleanup.length) return deleteDoc(ref);
    await finishCleanup(ref, cleanup, removeFile, true);
}
