const {test,expect} = require('@playwright/test');
const {execFileSync} = require('node:child_process');
const fixture = require('../../contracts/fixtures/dashboard.valid.json');

test('Google dashboard requires login, preserves drafts across 401 and confirms a versioned save', async ({page}, info) => {
  const dir = info.outputPath('connected');
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js','build','--config','web/vite.config.mts',
    '--mode','connected','--outDir',dir], {env:{...process.env,
    VITE_GOOGLE_CLIENT_ID:'example.apps.googleusercontent.com', VITE_GAS_DEPLOYMENT_ID:'test-deployment'}});
  await page.route('http://127.0.0.1:4173/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!/^\/(connected\.html|assets\/[\w-]+\.(js|css))$/.test(path)) return route.abort();
    return route.fulfill({path:dir+path});
  });
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType:'text/javascript', body:`window.google={accounts:{oauth2:{
      initTokenClient: opts=>({requestAccessToken:()=>opts.callback({access_token:'fake'})}),
      hasGrantedAllScopes:()=>true
    }}}`,
  }));
  const calls = [];
  const task = fixture.data.tournaments[0].tasks[2];
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
  await page.route('https://script.googleapis.com/**', route => {
    const req = route.request();
    if (req.method()==='OPTIONS') return route.fulfill({headers});
    expect(req.url()).toBe('https://script.googleapis.com/v1/scripts/test-deployment:run');
    expect(req.headers().authorization).toBe('Bearer fake');
    const data = req.postDataJSON();
    calls.push(data.function);
    expect(data.devMode).toBe(false);
    let body = fixture;
    if (data.function==='dashboardPatch') {
      expect(data.parameters).toEqual([{tournamentId:'winter',taskId:'equipment'},
        {version:task.version,changes:{summary:'変更内容'}}]);
      if (calls.length===2) return route.fulfill({headers,status:401,body:'private'});
      body = {ok:true,data:{changed:true,stateChanged:false,task:{...task,summary:'変更内容',version:'new-version'}}};
    }
    return route.fulfill({headers,json:{done:true,response:{result:{
      status:200,headers:{'Cache-Control':'no-store'},body,
    }}}});
  });
  await page.goto('/connected.html');
  await expect(page.locator('.kd-demo, .kd-tournament')).toHaveCount(0);
  expect(calls).toEqual([]);
  await page.click('[data-action="login"]');
  const row = page.locator('details[data-tournament="winter"][data-task="equipment"]');
  await row.locator('summary').click();
  await row.locator('[data-action="edit"]').click();
  await page.getByLabel('今の状況').fill('変更内容');
  await page.click('button[type=submit]');
  await expect(page.getByRole('alert')).toContainText('再接続');
  await expect(page.getByLabel('今の状況')).toHaveValue('変更内容');
  await page.click('[data-action="login"]');
  await expect(page.locator('[data-latest]')).toBeVisible();
  await page.click('[data-action="rebase"]');
  await page.click('button[type=submit]');
  await expect(page.locator('[data-live]')).toHaveText('概要を保存しました。');
  await expect(row).toContainText('変更内容');
  expect(calls).toEqual(['dashboardRead','dashboardPatch','dashboardRead','dashboardPatch']);
  await page.click('[data-action="logout"]');
  await expect(page.locator('.kd-tournament')).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain('fake');
});
