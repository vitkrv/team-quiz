import { appId, auth } from '../firebase';
import { configuredEndpoint, statsProxyPath } from '../utils/packStatsEndpoint';

const target = configuredEndpoint(import.meta.env.VITE_PACK_STATS_ENDPOINT);
export const statsEnabled = Boolean(target);
const endpoint = statsEnabled && import.meta.env.DEV ? statsProxyPath : target;

const discoveryTtl = 5 * 60 * 1000;
const discovery = new Map();
let session;

export function clearPackStatsCache() {
    session?.controller.abort();
    session = undefined;
    discovery.clear();
}

export function invalidatePackStats(packId) {
    discovery.delete(packId);
}

// Requests belong to the session so remounting a list can reuse an in-flight batch.
export async function loadPackStats(ids) {
    const user = auth?.currentUser;
    if (session?.user !== user) clearPackStatsCache();
    if (!user || !statsEnabled) throw new Error('Statistics unavailable');
    session ??= { user, controller: new AbortController() };
    const { signal } = session.controller;
    const now = Date.now();
    for (const [id, entry] of discovery) {
        if (entry.expires <= now) discovery.delete(id);
    }

    const missing = ids.filter(id => !discovery.has(id));
    if (missing.length) {
        const pending = requestStats('packs/stats', signal, 'POST', { ids: missing })
            .then(data => {
                const expires = Date.now() + discoveryTtl;
                for (const id of missing) {
                    if (discovery.get(id)?.pending === pending && Object.hasOwn(data, id) && data[id]) {
                        discovery.set(id, { value: data[id], expires });
                    }
                }
            })
            .finally(() => {
                // Omitted IDs and failed requests must be retryable immediately.
                for (const id of missing) {
                    if (discovery.get(id)?.pending === pending) discovery.delete(id);
                }
            });
        for (const id of missing) discovery.set(id, { pending });
    }

    await Promise.all(new Set(ids.map(id => discovery.get(id)?.pending)));
    if (signal.aborted || user !== auth.currentUser) throw new Error('Session changed');
    const result = new Map();
    for (const id of ids) {
        const value = discovery.get(id)?.value;
        if (value) result.set(id, value);
    }
    return result;
}

export async function requestStats(path, signal, method = 'GET', body) {
    const user = auth?.currentUser;
    if (!user || !statsEnabled) throw new Error('Statistics unavailable');
    const token = await user.getIdToken();
    if (user !== auth.currentUser || signal.aborted) throw new Error('Session changed');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timeout = setTimeout(cancel, 8000);
    signal.addEventListener('abort', cancel);
    try {
        const response = await fetch(endpoint + '/v1/' + path, {
            method, signal: controller.signal, redirect: 'error', cache: 'no-store',
            headers: {
                Authorization: 'Bearer ' + token, 'X-App-Namespace': appId,
                ...(body && { 'Content-Type': 'application/json' })
            },
            body: body && JSON.stringify(body)
        });
        if (user !== auth.currentUser) throw new Error('Session changed');
        if (!response.ok) throw Object.assign(new Error('Statistics unavailable'), { status: response.status });
        return await response.json();
    } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
    }
}
