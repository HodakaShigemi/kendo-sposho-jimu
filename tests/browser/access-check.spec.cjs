const {test, expect} = require('@playwright/test');

test('local access check reads only, redacts results and distinguishes rejection from missing evidence', async ({page}) => {
  const {createDashboardMock} = await import('../../shared/index.mjs');
  const mock = createDashboardMock();
  const ref = {tournamentId:'newyear',taskId:'attendance'};
  const input = {csv:'大会\n日程,仮回答欄A,仮回答欄B,仮回答欄C\n1/16,○,△,×\nコメント,"仮コメントA, 迎えあり",仮コメントB「保留」,',dateIndex:0,
    roster:['いち','に','さん','よん'].map((n,i)=>({id:'sample-0'+(i+1),name:'仮名'+n})),
    mapping:[1,2,3].map(i=>({ids:['sample-0'+i]}))};
  const preview = await mock.participation.preview(ref,input);
  await mock.participation.confirm(ref,{...input,version:preview.body.data.summary.version});
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript',body:`window.google={accounts:{oauth2:{
      initTokenClient: opts=>({requestAccessToken:()=>opts.callback({access_token:'fake'})}),hasGrantedAllScopes:()=>true}}}`,
  }));
  let mode = 'ok';
  const calls = [];
  await page.route('https://script.googleapis.com/**',async route=>{
    if (route.request().method()==='OPTIONS') return route.fulfill({headers});
    const {function:method,parameters} = route.request().postDataJSON();
    calls.push([method,...parameters]);
    if (mode==='network') return route.abort();
    const result = mode==='denied' ? await createDashboardMock({allowed:false}).participation.detail(ref)
      : method==='dashboardRead' ? await mock.loadDashboard()
      : parameters[2]?.linkOnly ? await mock.participation.surveyLink(ref) : await mock.participation.detail(ref);
    if (mode==='baseline' && result.body.data?.detail) result.body.data.detail.members[0].comment='確認中';
    if (mode==='missing' && result.body.data?.detail) result.body.data.detail.members.forEach(m=>m.comment='');
    if (mode==='changed' && result.body.data?.detail) result.body.data.detail.members[1].comment+='。';
    if (mode==='leak' && method==='dashboardRead') result.body.data.tournaments[0].place='仮コメントA, 迎えあり';
    if (mode==='extra' && parameters[2]?.linkOnly) result.body.data.detail={secret:'仮名一'};
    await route.fulfill({headers,json:{done:true,response:{result}}});
  });
  await page.goto('http://127.0.0.1:5174/check-access.html');
  await page.getByRole('checkbox').check();
  for (const [scenario,expected] of [['ok','コメント原文が一致'],['changed','権限検証用データと一致しません'],['baseline','初期サンプルと同じ概要'],['missing','仮名データが必要'],['leak','混入'],['extra','余分な項目'],
      ['denied','アクセスを拒否'],['network','判定はできません']]) {
    mode = scenario;
    calls.length = 0;
    await page.getByRole('button',{name:'Google に接続して確認'}).click();
    await expect(page.getByRole('status')).toContainText(expected);
    await expect(page.locator('body')).not.toContainText(/仮名いち|仮名よん|仮回答欄|仮コメント|fake/);
    const detail = ['dashboardParticipation','detail',ref];
    expect(calls).toEqual(['denied','network'].includes(mode) ? [detail] :
      [detail,[...detail,{linkOnly:true}],['dashboardRead']]);
  }
});

test('local denial check separates Google and server refusals from login, validation and transport failures', async ({page}) => {
  const {error} = await import('../../shared/task-update.mjs');
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript',body:`window.google={accounts:{oauth2:{
      initTokenClient: opts=>({requestAccessToken:()=>opts.callback({access_token:'fake'})}),hasGrantedAllScopes:()=>true}}}`,
  }));
  const calls = [];
  await page.route('https://script.googleapis.com/**',async route=>{
    const request = route.request();
    if (request.method()==='OPTIONS') return route.fulfill({headers});
    expect(request.headers().authorization).toBe('Bearer fake');
    expect(request.url()).toBe('https://script.googleapis.com/v1/scripts/test-deployment:run');
    const data = request.postDataJSON();
    expect(data.devMode).toBe(false);
    calls.push([data.function,...data.parameters]);
    const reply = result=>route.fulfill({headers,json:{done:true,response:{result}}});
    switch (calls.length) {
      case 1: return reply(error('FORBIDDEN'));
      case 2: return route.fulfill({headers,status:403,json:{error:{status:'PERMISSION_DENIED',message:'非公開'}}});
      case 3: return reply(error('VALIDATION_ERROR'));
      case 4: return route.abort();
      case 5: return route.fulfill({headers,status:401,json:{error:{status:'UNAUTHENTICATED'}}});
      default: return reply({status:200,body:{ok:true,data:'非公開'}});
    }
  });
  await page.goto('http://127.0.0.1:5174/check-access.html');
  const check = page.getByRole('button',{name:'別アカウントで拒否を確認'});
  const report = page.locator('[data-report]');
  await check.click();
  await expect(report).toContainText('出欠詳細　業務 API が拒否');
  await expect(report).toContainText('一覧　Google が拒否');
  await expect(report).toContainText('概要更新　権限拒否を確認できません');
  await check.click();
  await expect(report).toContainText('出欠詳細　通信または応答を確認できません');
  await expect(report).toContainText('一覧　権限拒否を確認できません（HTTP 401）');
  await expect(report).toContainText('概要更新　権限拒否を確認できません（HTTP 200）');
  await expect(page.locator('body')).not.toContainText(/非公開|fake|FORBIDDEN/);
  const probes = [['dashboardParticipation','detail',{tournamentId:'newyear',taskId:'attendance'}],
    ['dashboardRead'],['dashboardPatch',{tournamentId:'winter',taskId:'equipment'},{version:'verification-invalid',changes:{}}]];
  expect(calls).toEqual([...probes,...probes]);
});

test('account switch checks the bundled GAS handlers before any sheet access with another identity', async ({page}) => {
  const {backend} = require('../gas-api-fixture.cjs');
  const {prepareAccessSample} = await import('../../scripts/prepare-access-sample.mjs');
  const server = await backend();
  const {state} = server;
  state.rows = prepareAccessSample().trimEnd().split('\n');
  const original = [...state.rows];
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript',body:`let logins=0;window.google={accounts:{oauth2:{
      initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:++logins===1?'team':'other'})}),
      hasGrantedAllScopes:()=>true}}}`,
  }));
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,cache-control,pragma'};
  const denied = [];
  await page.route('https://script.googleapis.com/**',async route=>{
    const request = route.request();
    if (request.method()==='OPTIONS') return route.fulfill({headers});
    const other = request.headers().authorization === 'Bearer other';
    state.effective = state.active = other ? 'other@example.invalid' : server.props.TEAM_EMAIL;
    const {function:method,parameters} = request.postDataJSON();
    const result = method === 'dashboardRead' ? server.read()
      : method === 'dashboardParticipation' ? server.participation(...parameters)
      : method === 'dashboardPatch' ? server.write(parameters[1],parameters[0]) : null;
    expect(result).not.toBeNull();
    if (other) denied.push([method,result.status,result.body.error?.code]);
    return route.fulfill({headers,json:{done:true,response:{result}}});
  });
  await page.goto('http://127.0.0.1:5174/check-access.html');
  await page.getByRole('checkbox').check();
  await page.getByRole('button',{name:'Google に接続して確認'}).click();
  await expect(page.getByRole('status')).toContainText('コメント原文が一致');
  await expect(page.getByRole('status')).toContainText('同じ文字列はありません');
  const opens = state.opens;
  expect(opens).toBeGreaterThan(0);
  await page.getByRole('button',{name:'別アカウントで拒否を確認'}).click();
  await expect(page.locator('[data-report]')).toContainText('概要更新　業務 API が拒否');
  expect(denied).toEqual(['dashboardParticipation','dashboardRead','dashboardPatch'].map(name=>[name,403,'FORBIDDEN']));
  expect(state.opens).toBe(opens);
  expect(state.writes).toBe(0);
  expect(state.rows).toEqual(original);
  await expect(page.locator('body')).not.toContainText(/コメント原文が一致|仮名よん|仮回答欄|仮コメント/);
});
