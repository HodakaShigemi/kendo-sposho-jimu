const test = require('node:test');
const assert = require('node:assert/strict');
const {backend,ref,patch} = require('./gas-api-fixture.cjs');

test('deployed entry points check caller and execution identity before opening a spreadsheet', async () => {
  const {state,props,read,write,participation} = await backend();
  const attendance = {tournamentId:'newyear',taskId:'attendance'};
  function assertDenied(status) {
    assert.equal(read().status,status);
    assert.equal(write().status,status);
    assert.equal(write({...patch,role:'editor'}).status,status);
    assert.equal(participation('detail',attendance).status,status);
    assert.equal(participation('detail',attendance,{linkOnly:true}).status,status);
    assert.equal(participation('survey',attendance,{version:'sample',url:''}).status,status);
    assert.equal(state.opens,0);
    assert.equal(state.writes,0);
  }
  for (const [active,effective,status] of [['',props.TEAM_EMAIL,401],['other@example.invalid',props.TEAM_EMAIL,403],
    [props.TEAM_EMAIL,'other@example.invalid',403],[props.TEAM_EMAIL,'',403],
    ['other@example.invalid','other@example.invalid',403]]) {
    state.active = active;
    state.effective = effective;
    assertDenied(status);
  }
  state.active = state.effective = props.TEAM_EMAIL;
  props.TEAM_EMAIL = '';
  assertDenied(403);
  props.TEAM_EMAIL = state.active;
  props.PROBE_SPREADSHEET_ID = 'test';
  assert.equal(write().status,500);
  assert.equal(state.opens,0);
});

test('server persists a verified patch and rejects competing versions while allowing identical retries', async () => {
  const {read,write,state} = await backend();
  assert.equal(read().body.data.tournaments.length,2);
  const saved = write();
  assert.equal(saved.status,200);
  assert.equal(saved.headers['Cache-Control'],'no-store');
  assert.equal(saved.body.data.task.summary,'=変更');
  assert.equal(saved.body.data.task.version,'v-1');
  assert.deepEqual(read().body.data.tournaments[0].tasks[2],saved.body.data.task);
  assert.equal(write().body.data.changed,false);
  assert.equal(write({...patch,changes:{owner:'別担当'}}).body.error.code,'VERSION_CONFLICT');
  assert.equal(write({...patch,role:'editor'}).status,400);
  assert.equal(write(patch,{...ref,taskId:'missing'}).status,404);
  assert.equal(state.writes,1);
  assert.equal(state.locked,false);
});

test('server protects generated fields and rejects formulas or damaged storage', async () => {
  const {state,read,write} = await backend();
  const tournament = JSON.parse(state.rows[1]);
  Object.assign(tournament.tasks[2],{source:'participation',editableFields:['owner','due']});
  state.rows[1] = JSON.stringify(tournament);
  assert.equal(write().status,400);
  assert.equal(write({...patch,changes:{owner:'事務局'}}).status,200);
  state.formula = '=1';
  assert.equal(write().status,500);
  state.formula = '';
  state.rows[0] = 'GAS-PROBE-V1';
  assert.equal(read().status,500);
  assert.equal(state.writes,1);
});

test('lock timeout, lost response and failed readback never acknowledge a save', async () => {
  const {state,write} = await backend();
  state.locked = true;
  assert.equal(write().status,503);
  assert.equal(state.writes,0);
  state.locked = false;
  state.lost = true;
  assert.equal(write().status,503);
  assert.equal(state.locked,false);
  state.lost = false;
  assert.equal(write().body.data.changed,false);
  state.mismatch = true;
  assert.equal(write({version:'v-1',changes:{owner:'仮担当'}}).status,503);
  assert.equal(state.locked,false);
});

test('participation details are restricted and survive retries and owner changes without entering the dashboard', async () => {
  const {state, participation, read, write} = await backend();
  const target = {tournamentId:'newyear',taskId:'attendance'};
  const input = {csv:'大会\n日程,仮名\n1/16,△\nコメント,非公開',dateIndex:0,
    roster:[{id:'1',name:'仮名'},{id:'constructor',name:'未回答者'}],mapping:[{ids:['1']}]};
  const run = (op,request) => participation(op,target,request);
  const preview = run('preview',input).body.data;
  assert.equal(run('detail').body.data.detail,null);
  const request = {...input,version:preview.summary.version,answers:{yes:99}};
  assert.equal(run('confirm',{...request,mapping:[]}).status,400);
  assert.equal(state.writes,0);
  state.lost = true;
  assert.equal(run('confirm',request).status,503);
  state.lost = false;
  assert.equal(run('confirm',request).body.data.changed,false);
  assert.equal(state.writes,1);
  assert.equal(run('confirm',{...request,csv:input.csv.replace('△','○')}).status,409);
  const {task,summary} = run('get').body.data;
  assert.deepEqual(summary.answers,{yes:0,no:0,maybe:1,unanswered:1});
  assert.equal(write({version:task.version,changes:{owner:'係'}},target).status,200);
  assert.doesNotMatch(JSON.stringify([read(),run('get')]),/仮名|非公開|未回答者/);
  const {detail,summary:afterEdit} = run('detail').body.data;
  assert.equal(afterEdit.lastImportedAt,summary.lastImportedAt);
  assert.notEqual(afterEdit.version,summary.version);
  assert.equal(afterEdit.version,run('detail').body.data.task.version);
  assert.equal(detail.members[0].comment,'非公開');
  assert.equal(detail.members[1].status,'未回答');
  for (const [identity,status] of [['',401],['other@example.invalid',403]]) {
    state.active = identity;
    for (const op of ['get','detail','preview','confirm']) assert.equal(run(op,request).status,status);
  }
});

test('a changed cell or newly inserted formula prevents overwriting an out-of-band edit', async () => {
  const {state,write,participation} = await backend();
  state.externalEdit = '別の内容';
  assert.equal(write().status,409);
  const target = {tournamentId:'newyear',taskId:'attendance'};
  const request = {csv:'大会\n日程,仮名\n1/16,○',dateIndex:0,
    roster:[{id:'1',name:'仮名'}],mapping:[{ids:['1']}],version:'sample-newyear-r1'};
  assert.equal(participation('confirm',target,request).status,409);
  delete state.externalEdit;
  state.insertedFormula = '=A4';
  assert.equal(write().status,409);
  assert.equal(state.writes,0);
  assert.equal(state.locked,false);
});

test('inconsistent stored participation data blocks reads and writes without exposing details', async () => {
  const {state,read,write,participation} = await backend();
  const target = {tournamentId:'newyear',taskId:'attendance'};
  const input = {csv:'大会\n日程,仮名\n1/16,○',dateIndex:0,
    roster:[{id:'1',name:'仮名'}],mapping:[{ids:['1']}],version:'sample-newyear-r1'};
  assert.equal(participation('confirm',target,input).status,200);
  const original = state.rows[2];
  for (const alter of [
    row => {row.imports[0].detail.answers['1'].status = '×';},
    row => {row.tournament.tasks[0].summary = '仮名';},
    row => {row.imports[0].summary.tournamentId = 'winter';},
    row => {row.imports.push(row.imports[0]);},
    row => {delete row.imports;},
  ]) {
    const row = JSON.parse(original);
    alter(row);
    state.rows[2] = JSON.stringify(row);
    for (const response of [read(),write(),participation('detail',target)]) {
      assert.equal(response.status,500);
      assert.doesNotMatch(JSON.stringify(response),/仮名/);
    }
  }
  assert.equal(state.writes,1);
  state.rows[2] = original;
  assert.equal(read().status,200);
});

test('priority is shared, versioned, and independent of state and generated fields', async () => {
  const {read,write} = await backend();
  const target = {tournamentId:'newyear',taskId:'attendance'};
  const current = () => read().body.data.tournaments[1].tasks[0];
  const {version,state} = current();
  assert.equal(write({version,changes:{priority:'true'}},target).status,400);
  assert.equal(write({version,changes:{priority:true}},target).body.data.stateChanged,false);
  assert.equal(current().priority,true);
  assert.equal(current().state,state);
  assert.equal(write({version,changes:{priority:false}},target).status,409);
  assert.equal(write({version:current().version,changes:{priority:false}},target).status,200);
  assert.equal(current().priority,false);
});

test('survey links are private, survive CSV and patch writes, and reject stale or unsafe URLs', async () => {
  const {participation, read, write, state} = await backend();
  const target = {tournamentId:'newyear',taskId:'attendance'};
  const run = (op,input) => participation(op,target,input);
  const url = 'https://chouseisan.com/s?h='+'a'.repeat(32);
  const version = run('detail').body.data.task.version;
  for (const invalid of [url+'&edit=1', url.replace('.com','.com.example.invalid'),'javascript:alert(1)'])
    assert.equal(run('survey',{version,url:invalid}).status,400);
  assert.equal(run('survey',{version,url}).status,200);
  assert.equal(run('survey',{version,url:''}).status,409);
  const input = {version:run('detail').body.data.task.version, csv:'大会\n日程,仮名A\n1/16,○\nコメント,仮',dateIndex:0,
    roster:[{id:'1',name:'仮名A'}],mapping:[{ids:['1']}]};
  const saved = run('confirm',input).body.data;
  assert.equal(write({version:saved.task.version,changes:{priority:true}},target).status,200);
  const detail = run('detail').body.data;
  assert.equal(detail.surveyUrl,url);
  assert.deepEqual(run('detail',{linkOnly:true}).body.data,{task:detail.task,surveyUrl:url});
  assert.equal(JSON.stringify(read()).includes(url),false);
  assert.equal(JSON.stringify(run('get')).includes(url),false);
  assert.equal(run('survey',{version:detail.task.version,url:''}).status,200);
  assert.equal(run('detail').body.data.surveyUrl,'');
  assert.equal(run('detail').body.data.detail.members[0].comment,'仮');
  state.active='other@example.invalid';
  assert.equal(run('survey',{version,url}).status,403);
  assert.equal(run('detail',{linkOnly:true}).status,403);
});

test('isolated access sample preserves exact member data only in the authorized full detail', async () => {
  const {prepareAccessSample} = await import('../scripts/prepare-access-sample.mjs');
  const expected = require('../contracts/fixtures/access-sample.json');
  const {state,participation,read} = await backend();
  state.rows = prepareAccessSample().trimEnd().split('\n');
  const target = {tournamentId:'newyear',taskId:'attendance'};
  const data = participation('detail',target).body.data;
  assert.deepEqual(data.detail,expected);
  assert.deepEqual(data.summary.answers,{yes:1,maybe:1,no:1,unanswered:1});
  const list = read().body.data;
  assert.deepEqual(list.tournaments.find(t=>t.id===target.tournamentId).tasks.find(t=>t.id===target.taskId),data.task);
  const link = participation('detail',target,{linkOnly:true}).body.data;
  assert.deepEqual(link,{task:data.task,surveyUrl:''});
  const common = JSON.stringify([list,link,participation('get',target)]);
  for (const {name,respondent,comment} of expected.members) {
    for (const marker of [name,respondent,comment].filter(Boolean)) assert(!common.includes(marker));
  }
  assert.equal(state.writes,0);
});
