const {test, expect} = require('@playwright/test');
const {existsSync, readFileSync, readdirSync} = require('node:fs');
const {execFileSync} = require('node:child_process');
const {createServer} = require('node:https');
const {once} = require('node:events');

async function connect(page, responses, origin = 'http://127.0.0.1:5174') {
  const requests = [];
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = {accounts:{oauth2:{
      initTokenClient: options => ({requestAccessToken: () => options.callback({access_token:'test-only'})}),
      hasGrantedAllScopes: () => true
    }}}`,
  }));
  await page.route('https://script.googleapis.com/**', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({headers: {
      'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type',
    }});
    const payload = request.postDataJSON();
    expect(request.headers().authorization).toBe('Bearer test-only');
    expect(payload.function).toBe('checkConnection');
    expect(payload.devMode).toBe(false);
    requests.push(payload.parameters[0]);
    const next = responses.shift();
    await route.fulfill({headers: {'access-control-allow-origin': '*'},
      json: typeof next === 'number' ? {done:true, response:{result:{ok:true, revision:next}}} : next});
  });
  await page.goto(origin + '/gas-check.html');
  await page.fill('#client', 'sample.apps.googleusercontent.com');
  await page.fill('#deployment', 'sample');
  await page.click('#login');
  return requests;
}

test.describe('isolated HTTPS probe', () => {
  test.use({ignoreHTTPSErrors:true, viewport:{width:375, height:812}, isMobile:true, hasTouch:true});

  test('uses only its configured origin and stops on denied access', async ({page}, testInfo) => {
    const dir = testInfo.outputPath('probe');
    const cert = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', '-', '-days', '1', '-subj', '/CN=localhost'], {stdio:['ignore','pipe','ignore']});
    const files = new Map();
    const serve = () => createServer({key:cert, cert}, (req, res) => {
      if (!files.has(req.url)) return res.writeHead(404).end();
      res.writeHead(200, {'Content-Type':req.url.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8',
        'Cache-Control':'no-store'}).end(files.get(req.url));
    }).listen(0, '127.0.0.1');
    const servers = [serve(), serve()];
    try {
      await Promise.all(servers.map(server => once(server, 'listening')));
      const [origin, other] = servers.map(server => 'https://127.0.0.1:' + server.address().port);
      execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build',
        '--config', 'web/vite.probe.config.mts', '--outDir', dir], {
        env:{...process.env, PROBE_ORIGIN:origin},
      });
      expect(readdirSync(dir).sort()).toEqual(['assets', 'gas-check.html']);
      files.set('/gas-check.html', readFileSync(dir + '/gas-check.html'));
      for (const file of readdirSync(dir + '/assets')) {
        files.set('/assets/' + file, readFileSync(dir + '/assets/' + file));
      }
      const denied = {done:true, response:{result:{ok:false, message:'検証用の Google アカウントで開いてください。'}}};
      const calls = await connect(page, [denied, 2, denied], origin);
      const status = page.locator('#status');
      await expect(status).toContainText('アクセスを拒否');
      await expect(page.locator('#write')).toBeDisabled();
      await page.click('#login');
      await expect(status).toContainText('連番 2');
      await page.click('#write');
      await expect(status).toContainText('アクセスを拒否');
      await expect(page.locator('#read')).toBeDisabled();
      await expect(page.locator('#write')).toBeDisabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.goto(other + '/gas-check.html');
      await expect(status).toContainText('許可された検証用');
      await expect(page.locator('#login')).toBeDisabled();
      expect(calls).toEqual([{action:'read'}, {action:'read'}, {action:'write', revision:2}]);
    } finally {
      for (const server of servers) {
        server.close();
        server.closeAllConnections();
      }
    }
  });
});

test('probe reads back the written value and clears local authorization', async ({page}) => {
  expect(existsSync('web/dist/gas-check.html')).toBe(false);
  const calls = await connect(page, [4, 5, 5]);
  await expect(page.locator('#status')).toContainText('連番 4');
  await page.click('#write');
  await expect(page.locator('#status')).toHaveText(/^書き込み・再取得を確認\s+連番 5（\d+ ms）$/);
  expect(calls).toEqual([{action:'read'}, {action:'write', revision:4}, {action:'read'}]);
  await page.click('#clear');
  await expect(page.locator('#write')).toBeDisabled();
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain('test-only');
});

test('a rejected stale write requires a fresh read before retrying', async ({page}) => {
  const rejected = {ok:false, message:'連番が変わりました。もう一度読み込んでください。'};
  const calls = await connect(page, [4, {done:true, response:{result:rejected}}, 5]);
  await expect(page.locator('#status')).toContainText('連番 4');
  await page.click('#write');
  await expect(page.locator('#status')).toContainText('競合したため保存しませんでした');
  await expect(page.locator('#write')).toBeDisabled();
  await page.click('#read');
  await expect(page.locator('#status')).toContainText('連番 5');
  await expect(page.locator('#write')).toBeEnabled();
  expect(calls).toEqual([{action:'read'}, {action:'write', revision:4}, {action:'read'}]);
});

test('probe never reports success after a mismatched read or execution error', async ({page}) => {
  await connect(page, [4, 5, 6, {done:true, error:{message:'private'}}]);
  await expect(page.locator('#status')).toContainText('連番 4');
  await page.click('#write');
  await expect(page.locator('#status')).toContainText('保存結果は未確認');
  await page.click('#login');
  await expect(page.locator('#status')).toContainText('読み込めません');
  await expect(page.locator('#status')).not.toContainText('private');
  await expect(page.locator('#write')).toBeDisabled();
});
