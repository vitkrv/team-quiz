import { emptyStats, evaluateGame, isMember, projectGame, validStatsId } from '../src/utils/packStatistics.js';
import { retryConflict } from './firestore.js';

export class RequestError extends Error {
    constructor(status) {
        super(String(status));
        this.status = status;
    }
}

const visiblePack = pack => pack && !pack.deleting;
const packFields = ['ownerId', 'isPublic', 'deleting'];
const gamePath = id => 'packStatsGames/' + id;
const totalsPath = id => 'packStats/' + id;
const likePath = (id, uid) => totalsPath(id) + '/likes/' + uid;

function publicStats(data = null) {
    const { plays, likes, record } = data || emptyStats();
    return { plays, likes, record: record && { name: record.name, score: record.score } };
}

export async function browse(store, ids, uid) {
    const packs = await store.read(ids.map(id => 'packs/' + id), packFields);
    const allowed = ids.filter((_, i) => {
        const pack = packs[i].data;
        return visiblePack(pack) && (pack.isPublic === true || pack.ownerId === uid);
    });
    const rows = await store.read(allowed.map(totalsPath));
    return Object.fromEntries(rows.map(({ data }, i) => [allowed[i], publicStats(data)]));
}

function utcTime(value) {
    const match = typeof value === 'string' && value.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/);
    return match && Number.isFinite(Date.parse(value)) ? match[1] + '.' + (match[2] || '').padEnd(9, '0') + 'Z' : null;
}

export async function inspectGame(store, gameId, room, recap) {
    const evaluation = evaluateGame(room);
    if (!evaluation.play) return evaluation;
    const [pack] = await store.read(['packs/' + room.packId], packFields);
    if (!visiblePack(pack.data)) return { play: false, reason: 'missingPack' };
    let finishedAt = utcTime(recap?.completedAt);
    if (!finishedAt && evaluation.candidate && room.dataVersion === 2) {
        finishedAt = utcTime(await store.finishTime(gameId));
    }
    return { ...evaluation, finishedAt };
}

// Re-read after any conflicting write. A receipt and its aggregate always commit together.
export function finish(store, id, { hostUid = null, imported = false } = {}) {
    return retryConflict(async () => {
        const [{ data: room }, receipt, recap] = await store.read([
            'rooms/' + id, gamePath(id), 'rooms/' + id + '/recap/summary'
        ]);
        if (!room || (hostUid !== null && room.hostId !== hostUid)) throw new RequestError(403);
        if (room.status !== 'finished') throw new RequestError(409);
        if (receipt.data) return { ...receipt.data, duplicate: true };
        const result = await inspectGame(store, id, room, recap.data);
        const entry = { version: 1, play: result.play, reason: result.reason, imported };
        if (!result.play) {
            await store.commit([[receipt, entry]]);
            return entry;
        }
        const [totals] = await store.read([totalsPath(room.packId)]);
        const next = projectGame(totals.data || emptyStats(), result, id, result.finishedAt);
        Object.assign(entry, { packId: room.packId, finishedAt: result.finishedAt, ...next.outcome });
        await store.commit([[totals, next.totals], [receipt, entry]]);
        return entry;
    });
}

async function membership(store, id, uid) {
    const [{ data: room }, { data: entry }] = await store.read(['rooms/' + id, gamePath(id)]);
    if (!room || !isMember(room, uid) || !validStatsId(room.packId)) throw new RequestError(403);
    if (room.status !== 'finished' && room.status !== 'lobby') throw new RequestError(409);
    const [pack] = await store.read(['packs/' + room.packId], packFields);
    return { room, entry, available: Boolean(visiblePack(pack.data)) };
}

// Import order cannot reconstruct past celebrations. Only expose this game's score pair.
function recordOutcome(entry) {
    return entry.improved && !entry.imported ? { score: entry.score, previousScore: entry.previousScore } : null;
}

export async function gameRecord(store, id) {
    const [{ data: room }, { data: entry }] = await store.read(
        ['rooms/' + id, gamePath(id)], ['status', 'packId', 'play', 'improved', 'imported', 'score', 'previousScore']
    );
    if (room?.status !== 'finished' || !validStatsId(room.packId)) return { record: null };
    if (!entry) return { pending: true };
    const record = recordOutcome(entry);
    if (!entry.play || entry.packId !== room.packId || !record) return { record: null };
    const [pack] = await store.read(['packs/' + room.packId], packFields);
    return { record: visiblePack(pack.data) ? record : null };
}

export async function gameStatus(store, id, uid) {
    const { room, entry, available } = await membership(store, id, uid);
    if (!available) return { eligible: false };
    if (room.status === 'lobby') {
        const [totals] = await store.read([totalsPath(room.packId)]);
        return publicStats(totals.data);
    }
    if (!entry) return { pending: true };
    if (!entry.play || entry.packId !== room.packId) return { eligible: false };
    const [vote] = await store.read([likePath(room.packId, uid)]);
    return {
        eligible: true, liked: Boolean(vote.data),
        record: recordOutcome(entry)
    };
}

export function like(store, id, uid, desired) {
    return retryConflict(async () => {
        const { room, entry, available } = await membership(store, id, uid);
        if (!available || room.status !== 'finished' || !entry?.play || room.packId !== entry.packId) {
            throw new RequestError(409);
        }
        const [totals, vote] = await store.read([totalsPath(room.packId), likePath(room.packId, uid)]);
        if (!totals.data) throw new RequestError(409);
        if (Boolean(vote.data) !== desired) {
            const likes = totals.data.likes + (desired ? 1 : -1);
            if (likes < 0) throw new Error('Inconsistent like count');
            await store.commit([[vote, desired ? { gameId: id } : null], [totals, { ...totals.data, likes }]]);
        }
        return { liked: desired };
    });
}

// Replay the last completion at each page boundary. Receipts make overlap harmless.
export async function recover(store, limit = 6) {
    const [job] = await store.read(['packStatsJobs/recovery']);
    const rows = await store.recaps(job.data, limit);
    let processed = 0;
    for (const { path, data } of rows) {
        const [section, id, collection, key, extra] = path.split('/');
        if (section !== 'rooms' || collection !== 'recap' || key !== 'summary' || extra ||
            !validStatsId(id) || !data.finalized) continue;
        try {
            if (!(await finish(store, id)).duplicate) processed++;
        } catch (error) {
            if (!(error instanceof RequestError)) throw error;
            console.warn('Skipped orphaned recap', error.status);
        }
    }
    if (rows.length) {
        const end = rows[rows.length === limit ? rows.length - 2 : rows.length - 1];
        await store.commit([[job, { time: end.data.completedAt, reference: end.reference }]]);
    }
    return { scanned: rows.length, processed, more: rows.length === limit };
}
