export const statsProxyPath = '/api/stats';

export function configuredEndpoint(value) {
    if (!value) return null;
    try {
        const url = new URL(value);
        const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
        if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) return null;
        return url.href.replace(/\/+$/, '');
    } catch {
        return null;
    }
}
