import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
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
      name: 'connected-manifest',
      apply: 'build',
      generateBundle() {
        if (!connected) return;
        const asset = (name:string) => readFileSync(new URL('./public/' + name, import.meta.url));
        const manifest = JSON.parse(asset('manifest.webmanifest').toString());
        Object.assign(manifest, {
          id:'/connected.html', start_url:'/connected.html', scope:'/connected.html',
          name:'大会の準備（接続検証版）', short_name:'大会準備検証',
        });
        for (const icon of manifest.icons) icon.src = '/connected' + icon.src;
        for (const fileName of [...manifest.icons.map((icon:{src:string})=>icon.src.slice(1)), 'connected/icons/apple-touch-icon.png']) {
          this.emitFile({type:'asset', fileName, source:asset(fileName.slice('connected/'.length))});
        }
        this.emitFile({type:'asset',fileName:'connected.webmanifest',source:JSON.stringify(manifest)});
      },
      transformIndexHtml() {
        if (!connected) return [];
        return [
          {tag:'link',attrs:{rel:'manifest',href:'/connected.webmanifest',crossorigin:'use-credentials'}},
          {tag:'link',attrs:{rel:'apple-touch-icon',href:'/connected/icons/apple-touch-icon.png'}},
          {tag:'link',attrs:{rel:'icon',href:'/connected/icons/icon-192.png'}},
        ];
      },
    }, {
      name: 'connected-version',
      apply: 'build',
      // Include Vite's hashed script and stylesheet paths, plus HTML-only changes.
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          if (!connected) return;
          const version = createHash('sha256').update(html).digest('hex').slice(0,20);
          return [{tag:'meta',attrs:{name:'dashboard-version',content:version}}];
        },
      },
    }, {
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
