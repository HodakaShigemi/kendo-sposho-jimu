import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';

const origin = process.env.PROBE_ORIGIN;
if (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin ||
    origin.includes('*')) {
  throw new Error('PROBE_ORIGIN に HTTPS の生成元を1件、末尾の / なしで指定してください。');
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  define: {'import.meta.env.PROBE_ORIGIN': JSON.stringify(origin)},
  plugins: [{
    name: 'probe-csp',
    transformIndexHtml: html => html.replace(' ws://127.0.0.1:*', ''),
  }],
  build: {
    target: ['safari16.4', 'chrome111'],
    outDir: 'probe-dist',
    rolldownOptions: {input: fileURLToPath(new URL('gas-check.html', import.meta.url))},
  },
});
