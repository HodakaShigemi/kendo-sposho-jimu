const {test,expect} = require('@playwright/test');
const {execFileSync} = require('node:child_process');
const fixture = require('../../contracts/fixtures/dashboard.valid.json');

for (const touch of [false,true]) {
  test.describe(touch ? 'mobile' : 'desktop', () => {
    test.use({hasTouch:touch,isMobile:touch});
    test('Google dashboard requires login, preserves drafts across 401 and confirms a versioned save',
      async ({page}, info) => verifySession(page, info, touch));
  });
}

async function prepareConnected(page,info) {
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
}

// The app must not persist business data even while a session is active.
async function expectVolatileSession(page) {
  expect(await page.evaluate(async () => ({
    local:localStorage.length, session:sessionStorage.length, cookies:document.cookie,
    databases:(await indexedDB.databases()).length, caches:await caches.keys(),
    workers:(await navigator.serviceWorker.getRegistrations()).length,
    history:history.state,
  }))).toEqual({local:0,session:0,cookies:'',databases:0,caches:[],workers:0,history:null});
}

async function verifySession(page, info, touch) {
  const activate = control => touch ? control.tap() : control.click();
  await prepareConnected(page,info);
  // Check the requested cache mode explicitly because Playwright routing disables the HTTP cache.
  await page.addInitScript(()=>{
    const fetch = window.fetch.bind(window);
    window.apiCacheModes = [];
    window.fetch = (input,init)=>{
      const request = new Request(input,init);
      if (new URL(request.url).origin === 'https://script.googleapis.com') {
        window.apiCacheModes.push(request.cache);
      }
      return fetch(input,init);
    };
  });
  const calls = [];
  const {createDashboardMock} = await import('../../shared/index.mjs');
  const service = createDashboardMock().participation;
  let firstSave = true;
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
      expect(['detail','survey']).toContain(operation);
      if (operation === 'detail') {
        expect(input).toEqual({linkOnly:true});
        body = (await service.surveyLink(ref)).body;
        // Deployed v3 ignores linkOnly and may send previous answers too.
        if (!touch) body.data.detail = {date:'1/16',members:[{name:'仮名A',comment:'非公開'}]};
      } else {
        body = (await service.survey(ref,input)).body;
        if (firstSave) {
          firstSave = false;
          body.data.surveyUrl = '';
        }
      }
    }
    if (data.function==='dashboardPatch') {
      expect(data.parameters).toEqual([{tournamentId:'winter',taskId:'equipment'},
        {version:task.version,changes:{summary:'変更内容'}}]);
      if (calls.length===2) return route.fulfill({headers,status:401,body:'private'});
      body = {ok:true,data:{changed:true,stateChanged:false,task:{...task,summary:'変更内容',version:'new-version'}}};
    }
    const policy = data.function === 'dashboardRead' ? 'private, NO-STORE' :
      data.function === 'dashboardPatch' ? 'no-cache, private="X-First, no-store, X-Last"' : '';
    const responseHeaders = policy ? {...headers,'Cache-Control':policy} : headers;
    return route.fulfill({headers:responseHeaders,json:{done:true,response:{result:{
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
  await activate(page.locator('[data-action="login"]'));
  const row = page.locator('details[data-tournament="winter"][data-task="equipment"]');
  await activate(row.locator('summary'));
  await activate(row.locator('[data-action="edit"]'));
  await page.getByLabel('今の状況').fill('変更内容');
  await activate(page.locator('button[type=submit]'));
  await expect(page.getByRole('alert')).toContainText('再接続');
  await expect(page.getByLabel('今の状況')).toHaveValue('変更内容');
  await activate(page.locator('[data-action="login"]'));
  await expect(page.locator('[data-latest]')).toBeVisible();
  await activate(page.locator('[data-action="rebase"]'));
  await activate(page.locator('button[type=submit]'));
  await expect(page.locator('[data-live]')).toHaveText('概要を保存しました。');
  await expect(row).toContainText('変更内容');
  expect(calls).toEqual(['dashboardRead','dashboardPatch','dashboardRead','dashboardPatch']);
  const attendance = page.locator('details[data-tournament=newyear]');
  await activate(attendance.locator('summary'));
  await activate(attendance.locator('[data-action=participation]'));
  const eventUrl = 'https://chouseisan.com/s?h='+'f'.repeat(32);
  const url = page.getByLabel('集計用 URL');
  await url.fill(eventUrl);
  await activate(page.locator('#link'));
  await expect(page.locator('dialog [role=alert]')).toContainText('保存結果は未確認');
  await expect(url).toHaveValue(eventUrl);
  await expect(page.locator('[data-cache]')).toContainText('survey · Cache-Control ヘッダーなし · 結果未確認');
  await expect(page.locator('#event-page')).toBeHidden();
  await activate(page.locator('#link'));
  await expect(page.locator('#event-page')).toHaveAttribute('href',eventUrl);
  await expect(page.locator('dialog')).not.toContainText('非公開');
  await activate(page.locator('#dismiss'));
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(eventUrl);
  const log = page.locator('[data-cache]');
  await expect(log).toContainText('dashboardRead · HTTP 200 · Cache-Control no-store あり');
  await expect(log).toContainText('dashboardPatch · HTTP 200 · Cache-Control no-store なし');
  await expect(log).toContainText('dashboardParticipation · HTTP 200 · detail · Cache-Control ヘッダーなし');
  await expect(log).toContainText('survey · Cache-Control ヘッダーなし · 成功');
  await expect(log).not.toContainText('結果未確認');
  await expect(log).not.toContainText(eventUrl);
  await activate(row.locator('[data-action=edit]'));
  await page.getByLabel('今の状況').fill('未保存の入力');
  await expectVolatileSession(page);
  expect(await page.evaluate(()=>window.apiCacheModes)).toEqual(calls.map(()=> 'no-store'));
  page.once('dialog', dialog => dialog.dismiss());
  await activate(page.locator('[data-action="logout"]'));
  await expect(page.getByLabel('今の状況')).toHaveValue('未保存の入力');
  await page.context().setOffline(true);
  page.once('dialog', dialog => dialog.accept());
  await activate(page.locator('[data-action="logout"]'));
  await expect(page.locator('.kd-tournament,dialog,form')).toHaveCount(0);
  await expect(page.locator('[data-role]')).toBeEmpty();
  await expect(log).toHaveText('未接続');
  await expect(page.getByRole('button',{name:'Google で接続'})).toBeFocused();
  await expect(page.locator('[data-live]')).toHaveText('接続を終了しました。');
  await expectVolatileSession(page);
  await page.context().setOffline(false);
  const previousCalls = calls.length;
  await page.goto('about:blank');
  await page.goBack();
  await expect(page.getByRole('button',{name:'Google で接続'})).toBeVisible();
  await expect(page.locator('.kd-tournament,dialog,form')).toHaveCount(0);
  await expect(log).toHaveText('未接続');
  await expectVolatileSession(page);
  expect(calls).toHaveLength(previousCalls);
  await activate(page.locator('[data-action=login]'));
  await expect(row).toBeVisible();
  await activate(attendance.locator('summary'));
  await activate(attendance.locator('[data-action=participation]'));
  await expect(page.locator('#event-page')).toHaveAttribute('href',eventUrl);
  await expect(url).toHaveValue(eventUrl);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await expect(page.locator('.kd-tournament,dialog,form')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('非公開');
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain('fake');
}

test.describe('mobile session boundary',()=>{
  test.use({hasTouch:true,isMobile:true});
  test('a delayed save cannot write into the editor after leaving and reconnecting',async({page},info)=>{
    await prepareConnected(page,info);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
    const pending = Promise.withResolvers();
    await page.route('https://script.googleapis.com/**',async route=>{
      const req = route.request();
      if (req.method()==='OPTIONS') return route.fulfill({headers});
      if (req.postDataJSON().function==='dashboardPatch') {
        pending.resolve(route);
        return;
      }
      return route.fulfill({headers,json:{done:true,response:{result:{
        status:200,headers:{'Cache-Control':'no-store'},body:fixture,
      }}}});
    });
    await page.goto('/connected.html');
    const login = page.locator('[data-action=login]');
    const row = page.locator('details[data-tournament="winter"][data-task="equipment"]');
    async function edit(value) {
      await login.tap();
      await row.locator('summary').tap();
      await row.locator('[data-action=edit]').tap();
      await page.getByLabel('今の状況').fill(value);
    }
    await edit('前の入力');
    await page.locator('button[type=submit]').tap();
    const delayed = await pending.promise;
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    await expect(page.locator('form,.kd-tournament')).toHaveCount(0);
    await expect(login).toBeEnabled();
    await edit('再接続後の入力');
    const finished = page.waitForEvent('requestfinished',req=>req===delayed.request());
    await delayed.fulfill({headers,status:401,body:'private'});
    await finished;
    await expect(page.getByLabel('今の状況')).toHaveValue('再接続後の入力');
    await expect(page.locator('[data-error]')).toBeHidden();
    await expect(page.locator('[data-cache]')).not.toContainText('dashboardPatch');
    expect(errors).toEqual([]);
  });
});

test.describe('mobile connected updates',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:320,height:700}});
  test('new build detection preserves drafts and pending saves until the user reopens',async({page},info)=>{
    await prepareConnected(page,info);
    const {readFileSync} = require('node:fs');
    const html = readFileSync(info.outputPath('connected','connected.html'),'utf8');
    const marker = '1234567890abcdef1234';
    const next = html.replace(/(name="dashboard-version" content=")[a-f0-9]{20}/,'$1'+marker);
    expect(next).not.toBe(html);
    const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
    const {createDashboardMock} = await import('../../shared/index.mjs');
    const service = createDashboardMock();
    const save = Promise.withResolvers();
    const started = Promise.withResolvers();
    await page.route('https://script.googleapis.com/**',async route=>{
      const req = route.request();
      if (req.method()==='OPTIONS') return route.fulfill({headers});
      const call = req.postDataJSON();
      let result;
      if (call.function==='dashboardPatch') {
        started.resolve();
        await save.promise;
        result = await service.updateTask(...call.parameters);
      } else if (call.function==='dashboardParticipation') {
        result = await service.participation.surveyLink(call.parameters[1]);
      } else result = await service.loadDashboard();
      return route.fulfill({headers,json:{done:true,response:{result}}});
    });
    await page.goto('/connected.html');
    await page.getByText('接続の検証記録').tap();
    const check = page.getByRole('button',{name:'新版を確認'});
    const status = page.locator('[data-version-status]');
    const notice = page.locator('[data-update]');
    await check.tap();
    await expect(status).toContainText('最新版を使用中');
    await expect(notice).toBeHidden();
    const login = page.locator('[data-action=login]');
    await login.tap();
    const row = page.locator('details[data-tournament=winter][data-task=equipment]');
    await row.locator('summary').tap();
    await row.locator('[data-action=edit]').tap();
    const field = page.getByLabel('今の状況');
    await field.fill('更新中も保持する入力');
    let published = false;
    await page.route('**/connected.html',async route=>{
      expect(route.request().headers().authorization).not.toBe('Bearer fake');
      return route.fulfill({contentType:'text/html',body:published ? next : '<html>認証が必要です</html>'});
    });
    await check.tap();
    await expect(status).toContainText('確認できません');
    await expect(notice).toBeHidden();
    published = true;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await expect(notice).toContainText('入力を保存');
    await expect(status).toContainText('配信中の版　12345678');
    await expect(page.locator('[data-running-version]')).not.toContainText('12345678');
    await expect(field).toHaveValue('更新中も保持する入力');
    await page.locator('button[type=submit]').tap();
    await started.promise;
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await expect(field).toBeDisabled();
    await expect(field).toHaveValue('更新中も保持する入力');
    save.resolve();
    await expect(row).toContainText('更新中も保持する入力');
    await expect(page.locator('form')).toHaveCount(0);
    const survey = page.locator('details[data-tournament=newyear]');
    await survey.locator('summary').tap();
    await survey.locator('[data-action=participation]').tap();
    const url = 'https://chouseisan.com/s?h='+'c'.repeat(32);
    await page.getByLabel('集計用 URL').fill(url);
    const checked = page.waitForResponse(r=>r.url().endsWith('/connected.html'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await checked;
    await expect(page.getByLabel('集計用 URL')).toHaveValue(url);
    page.once('dialog',d=>d.accept());
    await page.locator('#dismiss').tap();
    await expect(page.locator('dialog')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('meta[name=dashboard-version]')).toHaveAttribute('content',marker);
    await expect(page.locator('[data-running-version]')).toContainText('表示中の版　12345678');
    await expect(notice).toBeHidden();
    await login.tap();
    await expect(row).toContainText('更新中も保持する入力');
  });
});

test('diagnostics replace prior success after application rejection or a lost response',async({page},info)=>{
  await prepareConnected(page,info);
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
  let reads = 0;
  await page.route('https://script.googleapis.com/**',async route=>{
    if (route.request().method()==='OPTIONS') return route.fulfill({headers});
    if (++reads === 3) return route.abort();
    const body = reads===1 ? fixture : {ok:false,error:{code:'TEMPORARILY_UNAVAILABLE',message:'試験用の応答'}};
    return route.fulfill({headers:{...headers,'Cache-Control':'no-store'},json:{done:true,response:{result:{
      status:reads===1 ? 200 : 503,headers:{'Cache-Control':'no-store'},body,
    }}}});
  });
  await page.goto('/connected.html');
  const log = page.locator('[data-cache]');
  await page.locator('[data-action=login]').click();
  await expect(log).toContainText('HTTP 200 · Cache-Control no-store あり · 成功');
  await page.locator('[data-action=login]').click();
  await expect(log).toContainText('HTTP 200 · Cache-Control no-store あり · 処理失敗');
  await expect(log).not.toContainText('試験用の応答');
  await page.locator('[data-action=retry]').click();
  await expect(log).toContainText('応答なし · Cache-Control 取得できません · 結果未確認');
  await expect(log).not.toContainText('HTTP 200');
});
