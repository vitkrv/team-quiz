import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { configuredEndpoint, statsProxyPath } from './src/utils/packStatsEndpoint.js';

const headers = { 'Content-Security-Policy': "frame-ancestors 'none'" };

export default defineConfig(({ command, mode, isPreview }) => {
    const server = { headers };
    if (command === 'serve' && !isPreview) {
        const env = loadEnv(mode, '.', 'VITE_PACK_STATS_ENDPOINT');
        const target = configuredEndpoint(env.VITE_PACK_STATS_ENDPOINT);
        if (target) {
            server.proxy = {
                [statsProxyPath + '/v1/']: {
                    target,
                    changeOrigin: true,
                    rewrite: path => path.slice(statsProxyPath.length),
                    configure(proxy) {
                        proxy.on('proxyReq', (outgoing, request) => {
                            outgoing.removeHeader('cookie');
                            // Same-origin GETs often lack Origin. Keep any explicit origin intact.
                            const { host, origin } = request.headers;
                            if (!origin && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
                                outgoing.setHeader('Origin', 'http://' + host);
                            }
                        });
                    }
                }
            };
        }
    }
    return { plugins: [react()], server, preview: { headers } };
});
