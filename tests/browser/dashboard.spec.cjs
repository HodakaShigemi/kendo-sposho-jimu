const {test, expect} = require('@playwright/test');
const {readFile, writeFile} = require('node:fs/promises');
const row = page => page.locator('details[data-tournament="winter"][data-task="equipment"]');
const form = page => page.locator('form');
async function edit(page) {
  await page.goto('/');
  await expect(page.locator('.kd-tournament')).toHaveCount(2);
  await row(page).locator('summary').click();
  await row(page).getByRole('button', {name: '概要を更新'}).click();
}
async function scenario(page, value) {
  const demo = page.locator('.kd-demo');
  if (!(await demo.evaluate(e => e.open))) await demo.locator('summary').click();
  await page.locator('[data-demo-scenario]').selectOption(value);
}

test('compact cards show every parallel task and waiting reason at 320px without overflow', async ({page}, testInfo) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {if (msg.type() === 'error') errors.push(msg.text());});
  await page.setViewportSize({width: 320, height: 760});
  await page.goto('/');
  await expect(page.locator('details[data-task]')).toHaveCount(6);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.locator('[data-update]')).toBeHidden();
  await expect(page.getByText('待ち：参加確認の完了', {exact: true})).toBeVisible();
  await expect(row(page).getByText('次：不足品を確認する', {exact: true})).toBeVisible();
  await expect(page.locator('details[data-task][open]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText('詳細を確認＋')).toHaveCount(0);
  await expect(page.locator('[data-action="sound"]')).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({path: testInfo.outputPath('compact-320.png'), fullPage: true});
  expect(errors).toEqual([]);
});

test('detail navigation and viewer session never expose edit controls', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: '冬季交流大会（サンプル）の大会詳細'}).click();
  await expect(page.locator('details[data-task]')).toHaveCount(5);
  await expect(page.getByText('市民体育館（仮） · 未完了 3業務')).toBeVisible();
  await page.getByRole('button', {name: '← 大会一覧へ'}).click();
  await page.locator('.kd-demo summary').click();
  await page.locator('[data-demo-role]').selectOption('viewer');
  await expect(page.locator('[data-role]')).toHaveText('閲覧（サンプル）');
  await row(page).locator('summary').click();
  await expect(page.getByRole('button', {name: '概要を更新'})).toHaveCount(0);
  await expect(page.locator('[data-action="sound"]')).toBeHidden();
});

test('failed save preserves input and retry reports confirmed state change only', async ({page}) => {
  await edit(page);
  await form(page).getByLabel('今の状況').fill('確認済みの備品');
  await form(page).getByRole('combobox', {name: '状態', exact: true}).selectOption('完了');
  await scenario(page, 'failure');
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('[data-error]')).toBeVisible();
  await expect(form(page).getByLabel('今の状況')).toHaveValue('確認済みの備品');
  await expect(page.locator('[data-live]')).not.toContainText('ありがとうございます');
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('[data-live]')).toContainText('対応ありがとうございます');
  await expect(row(page).locator('.kd-summary')).toHaveText('確認済みの備品');
});

test('conflict keeps draft, exposes latest, and reapplies only changed fields', async ({page}) => {
  await edit(page);
  await form(page).getByLabel('担当', {exact: true}).fill('新しい備品担当');
  await scenario(page, 'conflict');
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('[data-error]')).toContainText('競合');
  await expect(form(page).getByLabel('担当', {exact: true})).toHaveValue('新しい備品担当');
  await form(page).getByRole('button', {name: '最新情報を確認', exact: true}).click();
  await expect(page.locator('[data-latest]')).toContainText('別の画面で更新した概要');
  await expect(form(page).getByLabel('今の状況')).toHaveValue('共用備品を確認中');
  await form(page).getByRole('button', {name: '最新情報に入力を再適用'}).click();
  await expect(form(page).getByLabel('今の状況')).toHaveValue(/別の画面で更新した概要/);
  await expect(form(page).getByLabel('担当', {exact: true})).toHaveValue('新しい備品担当');
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(row(page).locator('.kd-summary')).toContainText('別の画面で更新した概要');
  await expect(row(page).getByText('新しい備品担当', {exact: true})).toBeVisible();
});

test('lost response remains unconfirmed; identical retry produces no duplicate thanks', async ({page}) => {
  await edit(page);
  await form(page).getByRole('combobox', {name: '状態', exact: true}).selectOption('完了');
  await scenario(page, 'lost');
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('[data-error]')).toBeVisible();
  await expect(page.locator('[data-live]')).not.toContainText('ありがとうございます');
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('[data-live]')).toHaveText('変更はありません。');
});

test('offline save keeps draft and never claims success; normal text remains escaped', async ({page, context}) => {
  await edit(page);
  const text = '<img src=x onerror=alert(1)>備品を確認';
  await form(page).getByLabel('今の状況').fill(text);
  await context.setOffline(true);
  await expect(page.locator('[data-network]')).toBeVisible();
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(page.locator('[data-error]')).toContainText('通信できません');
  await expect(form(page).getByLabel('今の状況')).toHaveValue(text);
  await expect(page.locator('[data-live]')).not.toContainText('保存しました');
  await context.setOffline(false);
  await form(page).getByRole('button', {name: '保存', exact: true}).click();
  await expect(row(page).locator('.kd-summary')).toHaveText(text);
  await expect(row(page).locator('img')).toHaveCount(0);
});

test('load failure can be retried without presenting data as successfully loaded', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('.kd-tournament')).toHaveCount(2);
  await page.locator('.kd-demo summary').click();
  await page.getByRole('button', {name: '読み込み失敗を試す'}).click();
  await expect(page.locator('main [role="alert"]')).toBeVisible();
  await expect(page.locator('.kd-tournament')).toHaveCount(0);
  await page.getByRole('button', {name: '再読み込み', exact: true}).click();
  await expect(page.locator('.kd-tournament')).toHaveCount(2);
});

test('installed worker caches only public shell; offline start does not load business data', async ({page, context}) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator('.kd-tournament')).toHaveCount(2);
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.evaluate(async () => {
    await fetch('/api/probe');
    await fetch('/login?token=sample');
    await fetch('/?token=sample');
    await fetch('/index.html', {headers: {Authorization: 'Bearer sample'}});
  });
  const keys = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = (await Promise.all(names.map(async name => (await caches.open(name)).keys()))).flat();
    return requests.map(request => new URL(request.url).pathname + new URL(request.url).search);
  });
  expect(keys).toContain('/index.html');
  expect(keys.some(path => /api|login|token/.test(path))).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', {name: '大会の準備'})).toBeVisible();
  await expect(page.locator('main [role="alert"]')).toContainText('通信できません');
  await expect(page.locator('.kd-tournament')).toHaveCount(0);
});

test('new worker waits while editing and saving, and activates after all old tabs close', async ({page, context}) => {
  const original = await readFile('web/dist/sw.js', 'utf8');
  try {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect(page.locator('.kd-tournament')).toHaveCount(2);
    await row(page).locator('summary').click();
    await row(page).getByRole('button', {name: '概要を更新'}).click();
    await form(page).getByLabel('今の状況').fill('更新中も保持する入力');
    let navigated = false;
    page.on('framenavigated', () => {navigated = true;});
    await writeFile('web/dist/sw.js', original.replace(/kamiken-static-[a-f0-9]+/, 'kamiken-static-test-update'));
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await expect(page.locator('[data-update]')).toContainText('新しい版があります');
    await expect(form(page).getByLabel('今の状況')).toHaveValue('更新中も保持する入力');
    await form(page).getByRole('button', {name: '保存', exact: true}).click();
    await expect(page.locator('[data-live]')).toContainText('保存しました');
    expect(navigated).toBe(false);
    expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(true);
    await page.close();
    const next = await context.newPage();
    await next.goto('/');
    await next.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => next.evaluate(() => caches.keys())).toEqual(['kamiken-static-test-update']);
  } finally {await writeFile('web/dist/sw.js', original);}
});

test('navigation cannot silently discard a draft', async ({page}) => {
  await edit(page);
  await form(page).getByLabel('今の状況').fill('保持する下書き');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', {name: '冬季交流大会（サンプル）の大会詳細'}).click();
  await expect(form(page).getByLabel('今の状況')).toHaveValue('保持する下書き');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: '冬季交流大会（サンプル）の大会詳細'}).click();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByRole('button', {name: '← 大会一覧へ'})).toBeVisible();
});
