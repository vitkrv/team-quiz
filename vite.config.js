import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const headers = { 'Content-Security-Policy': "frame-ancestors 'none'" };

export default defineConfig({
    plugins: [react()],
    server: { headers },
    preview: { headers }
});
