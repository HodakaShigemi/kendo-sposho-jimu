import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';

export default defineConfig(({mode}) => {
  const connected = mode === 'connected';
  if (connected && (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(process.env.VITE_GOOGLE_CLIENT_ID || '') ||
      !/^[\w-]+$/.test(process.env.VITE_GAS_DEPLOYMENT_ID || ''))) {
    throw new Error('VITE_GOOGLE_CLIENT_ID と VITE_GAS_DEPLOYMENT_ID を設定してください。');
  }
  return {
    publicDir: connected ? false : 'public',
    root: fileURLToPath(new URL('.', import.meta.url)),
    resolve: {
      alias: [{find: /^\.\/schema-validators\.mjs$/, replacement: fileURLToPath(new URL('./.generated/validators.mjs', import.meta.url))}],
    },
    plugins: [{
      name: 'development-csp',
      apply: 'serve',
      // Vite injects styles and a websocket only in development. Production stays strict.
      transformIndexHtml: html => html.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:*"),
    }],
    server: {host: '127.0.0.1'},
    build: {target: ['safari16.4', 'chrome111'], outDir: connected ? 'connected-dist' : 'dist', emptyOutDir: true,
      rolldownOptions: connected ? {input:fileURLToPath(new URL('connected.html', import.meta.url))} : undefined},
  };
});
