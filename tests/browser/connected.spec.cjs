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
    if (!/^\/(connected\.html|connected\.webmanifest|connected\/icons\/[\w-]+\.png|assets\/[\w-]+\.(js|css))$/.test(path)) return route.abort();
    return route.fulfill({path:dir+path});
  });
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType:'text/javascript', body:`window.google={accounts:{oauth2:{
      initTokenClient: opts=>({requestAccessToken:()=>opts.callback({access_token:'fake'})}),
      hasGrantedAllScopes:()=>true
    }}}`,
  }));
  const calls = [];
  const {createDashboardMock} = await import('../../shared/index.mjs');
  const service = createDashboardMock().participation;
  const task = fixture.data.tournaments[0].tasks[2];
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
  await page.route('https://script.googleapis.com/**', async route => {
    const req = route.request();
    if (req.method()==='OPTIONS') return route.fulfill({headers});
    expect(req.url()).toBe('https://script.googleapis.com/v1/scripts/test-deployment:run');
    expect(req.headers().authorization).toBe('Bearer fake');
    const data = req.postDataJSON();
    calls.push(data.function);
    expect(data.devMode).toBe(false);
    let body = fixture;
    if (data.function === 'dashboardParticipation') {
      const [operation,ref,input] = data.parameters;
      expect(ref).toEqual({tournamentId:'newyear',taskId:'attendance'});
      body = (await service[operation](ref,input)).body;
    }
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
  const manifestLink = page.locator('link[rel=manifest]');
  await expect(manifestLink).toHaveAttribute('crossorigin','use-credentials');
  const manifest = await page.evaluate(async () => {
    const app = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const icons = [...app.icons.map(i=>i.src), document.querySelector('link[rel=apple-touch-icon]').href];
    for (const src of icons) {
      const icon = new Image();
      icon.src = src;
      await icon.decode();
    }
    return app;
  });
  expect(manifest).toMatchObject({start_url:'/connected.html',id:'/connected.html',display:'standalone'});
  expect(manifest.name).toContain('検証');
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
  const attendance = page.locator('details[data-tournament=newyear]');
  await attendance.locator('summary').click();
  await attendance.locator('[data-action=participation]').click();
  await page.getByLabel(/対象者名簿/).fill('仮名A');
  await page.locator('input[type=file]').setInputFiles({name:'demo.csv',mimeType:'text/csv',
    buffer:Buffer.from('大会\n日程,仮名A\n1/16,○\nコメント,非公開')});
  await page.locator('#date').selectOption({index:1});
  await page.click('#preview');
  await page.click('#confirm');
  await expect(attendance).toContainText('○ 1人');
  await expect(page.locator('body')).not.toContainText('非公開');
  await attendance.locator('[data-action=participation]').click();
  await expect(page.locator('#saved')).toContainText('非公開');
  await page.click('#dismiss');
  await expect(page.locator('[data-cache]')).toContainText('dashboardParticipation · HTTP 200');
  await page.click('[data-action="logout"]');
  await expect(page.locator('.kd-tournament')).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain('fake');
});
