const {test, expect} = require('@playwright/test');
const {existsSync} = require('node:fs');

async function connect(page, responses) {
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
  await page.goto('http://127.0.0.1:5174/gas-check.html');
  await page.fill('#client', 'sample.apps.googleusercontent.com');
  await page.fill('#deployment', 'sample');
  await page.click('#login');
  return requests;
}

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
