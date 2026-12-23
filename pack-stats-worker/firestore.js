import { validStatsId } from '../src/utils/packStatistics.js';

function decode(value) {
    if (value.arrayValue) return (value.arrayValue.values || []).map(decode);
    if (value.mapValue) return decodeFields(value.mapValue.fields);
    if ('integerValue' in value) return Number(value.integerValue);
    if ('nullValue' in value) return null;
    if ('timestampValue' in value) return value.timestampValue;
    return value.booleanValue ?? value.stringValue ?? value.doubleValue ?? null;
}

const decodeFields = fields => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, decode(v)]));
const encodeFields = data => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, encode(v)]));
function encode(v) {
    if (v === null) return { nullValue: null };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (Number.isSafeInteger(v)) return { integerValue: String(v) };
    if (typeof v === 'object') return { mapValue: { fields: encodeFields(v) } };
    throw new Error('Invalid statistics field');
}

export class Conflict extends Error {}

// REST reads use narrow masks for pack browsing. Writes use atomic compare-and-set
// commits, including exists:false on new game receipts, votes and summaries.
export function createStore(project, namespace, getToken, origin = 'https://firestore.googleapis.com') {
    if (!validStatsId(project) || !validStatsId(namespace)) throw new Error('Invalid Firestore target');
    const root = `projects/${project}/databases/(default)/documents`;
    const base = `${root}/artifacts/${namespace}/public/data`;
    const name = path => {
        if (!path.split('/').every(validStatsId)) throw new Error('Invalid path');
        return base + '/' + path;
    };
    async function request(resource, body) {
        const response = await fetch(origin + '/v1/' + resource, {
            method: 'POST', signal: AbortSignal.timeout(15000),
            headers: { Authorization: 'Bearer ' + await getToken(), 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!response.ok) {
            const status = (await response.json().catch(() => null))?.error?.status;
            if (['ABORTED', 'ALREADY_EXISTS', 'FAILED_PRECONDITION', 'NOT_FOUND'].includes(status)
                && resource.endsWith(':commit')) throw new Conflict();
            throw new Error('Firestore ' + (status || response.status));
        }
        return response.json();
    }

    const parse = doc => ({
        path: doc.name.slice(base.length + 1), version: doc.updateTime, data: decodeFields(doc.fields)
    });

    async function read(paths, fieldPaths) {
        if (!paths.length) return [];
        const rows = await request(root + ':batchGet', {
            documents: paths.map(name), ...(fieldPaths ? { mask: { fieldPaths } } : {})
        });
        const found = new Map(rows.filter(row => row.found).map(row => [row.found.name, parse(row.found)]));
        return paths.map(path => found.get(name(path)) || { path, data: null, version: null });
    }

    async function commit(changes) {
        const writes = changes.map(([doc, data]) => ({
            currentDocument: doc.version ? { updateTime: doc.version } : { exists: false },
            ...(data === null ? { delete: name(doc.path) } :
                { update: { name: name(doc.path), fields: encodeFields(data) } })
        }));
        await request(root + ':commit', { writes });
    }

    async function query(parent, structuredQuery) {
        const rows = await request((parent ? name(parent) : base) + ':runQuery', { structuredQuery });
        return rows.filter(row => row.document?.name.startsWith(base + '/')).map(row => parse(row.document));
    }

    const order = fieldPath => ({ field: { fieldPath }, direction: 'ASCENDING' });
    const equals = (fieldPath, value) => ({ fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: encode(value) } });
    return {
        read, commit,
        async finishTime(gameId) {
            const [event] = await query('rooms/' + gameId, {
                from: [{ collectionId: 'history' }], where: equals('type', 'game_finished'), limit: 1
            });
            return event?.data.recordedAt;
        },
        rooms(after, limit) {
            return query('', {
                from: [{ collectionId: 'rooms' }], where: equals('status', 'finished'),
                orderBy: [order('__name__')], limit,
                ...(after && { startAt: { before: false, values: [{ referenceValue: name('rooms/' + after) }] } })
            });
        },
        async recaps(cursor, limit) {
            // Ordered collection group queries require the database root. Only
            // read completion metadata and never follow a foreign room path.
            const structuredQuery = {
                from: [{ collectionId: 'recap', allDescendants: true }],
                select: { fields: [{ fieldPath: 'completedAt' }, { fieldPath: 'finalized' }] },
                orderBy: [order('completedAt'), order('__name__')], limit,
                ...(cursor && { startAt: { before: false, values: [
                    { timestampValue: cursor.time }, { referenceValue: cursor.reference }
                ] } })
            };
            const rows = await request(root + ':runQuery', { structuredQuery });
            return rows.filter(row => row.document).map(({ document }) => ({
                reference: document.name,
                path: document.name.startsWith(base + '/rooms/') ? document.name.slice(base.length + 1) : '',
                data: decodeFields(document.fields)
            }));
        }
    };
}

export async function retryConflict(operation) {
    for (let attempt = 0; ; attempt++) {
        try {
            return await operation();
        } catch (error) {
            if (!(error instanceof Conflict) || attempt >= 4) throw error;
            await new Promise(resolve => setTimeout(resolve, Math.random() * 50 * (2 ** attempt)));
        }
    }
}
