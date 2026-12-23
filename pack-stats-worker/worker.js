import { serviceToken, verifyUser } from './auth.js';
import { createStore } from './firestore.js';
import { browse, finish, gameRecord, gameStatus, like, recover, RequestError } from './statistics.js';
import { validStatsId } from '../src/utils/packStatistics.js';

const stores = new WeakMap();

function allowedOrigins(value) {
    if (!value) return [];
    const origins = value.split(',').map(origin => origin.trim());
    return origins.every(origin => {
        try {
            const url = new URL(origin);
            const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
            return url.origin === origin && (url.protocol === 'https:' || local);
        } catch {
            return false;
        }
    }) ? origins : [];
}

function storeFor(env) {
    if (!stores.has(env)) {
        if (!validStatsId(env.FIREBASE_PROJECT_ID) || !validStatsId(env.APP_NAMESPACE) ||
            !allowedOrigins(env.ALLOWED_ORIGINS).length) throw new Error('Invalid statistics Worker configuration');
        let account;
        try {
            account = JSON.parse(env.SERVICE_ACCOUNT_JSON);
        } catch {
            // JSON syntax errors can include part of the secret in their message.
            throw new Error('Invalid SERVICE_ACCOUNT_JSON');
        }
        if (account?.type !== 'service_account' || account.project_id !== env.FIREBASE_PROJECT_ID ||
            typeof account.client_email !== 'string' || !account.client_email.includes('@') ||
            typeof account.private_key !== 'string' || !account.private_key.startsWith('-----BEGIN PRIVATE KEY-----')) {
            throw new Error('Invalid or mismatched service account');
        }
        stores.set(env, createStore(env.FIREBASE_PROJECT_ID, env.APP_NAMESPACE, serviceToken(account)));
    }
    return stores.get(env);
}

async function field(request, key) {
    if (!request.headers.get('Content-Type')?.startsWith('application/json') ||
        Number(request.headers.get('Content-Length')) > 8192) throw new RequestError(400);
    const body = await request.json().catch(() => null);
    if (!body || !Object.hasOwn(body, key) || Object.keys(body).length !== 1) throw new RequestError(400);
    return body[key];
}

export async function route(request, store, uid) {
    const { pathname } = new URL(request.url);
    if (pathname === '/v1/packs/stats' && request.method === 'POST') {
        const ids = await field(request, 'ids');
        if (!Array.isArray(ids) || ids.length > 40 || !ids.every(validStatsId)) throw new RequestError(400);
        return browse(store, [...new Set(ids)], uid);
    }
    const match = pathname.match(/^\/v1\/games\/([a-zA-Z0-9_-]{1,128})\/(status|record|finish|like)$/);
    if (!match) throw new RequestError(404);
    const [, id, action] = match;
    if (action === 'finish' && request.method === 'POST') {
        // Some proxies deliver a zero-byte POST as a stream rather than null.
        if (request.body) {
            for await (const chunk of request.body) {
                if (chunk.byteLength) throw new RequestError(400);
            }
        }
        await finish(store, id, { hostUid: uid });
        return gameStatus(store, id, uid);
    }
    if (action === 'status' && request.method === 'GET') return gameStatus(store, id, uid);
    if (action === 'record' && request.method === 'GET') return gameRecord(store, id);
    if (action === 'like' && request.method === 'PUT') {
        const desired = await field(request, 'liked');
        if (typeof desired !== 'boolean') throw new RequestError(400);
        return like(store, id, uid, desired);
    }
    throw new RequestError(405);
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin');
        if (!origin || !allowedOrigins(env.ALLOWED_ORIGINS).includes(origin)) {
            return new Response(null, { status: 403 });
        }
        const headers = {
            'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-App-Namespace',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'
        };
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
        try {
            if (env.ENABLED !== 'true') throw new RequestError(503);
            if (request.headers.get('X-App-Namespace') !== env.APP_NAMESPACE) throw new RequestError(400);
            const uid = await verifyUser(request, env.FIREBASE_PROJECT_ID);
            return Response.json(await route(request, storeFor(env), uid), { headers });
        } catch (error) {
            const status = error instanceof RequestError ? error.status : 503;
            if (status === 503) console.error('Statistics request unavailable', error.name);
            return Response.json({ error: status }, { status, headers });
        }
    },
    async scheduled(_event, env) {
        if (env.ENABLED === 'true') console.info('Statistics recovery', await recover(storeFor(env)));
    }
};
