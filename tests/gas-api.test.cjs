const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fixture = require('../contracts/fixtures/dashboard.valid.json');
const bundle = import('../scripts/build-gas-api.mjs').then(module => module.bundleApi());
const ref = {tournamentId:'winter', taskId:'equipment'};
const patch = {version:'sample-equipment-r1', changes:{summary:'  =変更  '}};

async function backend() {
  const props = {TEAM_EMAIL:'team@example.invalid', DASHBOARD_SPREADSHEET_ID:'test'};
  const state = {active:props.TEAM_EMAIL, effective:props.TEAM_EMAIL, locked:false, opens:0, writes:0,
    rows:['DASHBOARD-V1', ...fixture.data.tournaments.map(item => JSON.stringify(item))]};
  const sheet = {
    getLastRow:() => state.rows.length,
    getRange(row) {
      let written = false;
      return {
        getValues:() => state.rows.map(value => [value]),
        getFormulas:() => [[state.formula || '']],
        setValue(value) {
          assert(state.locked);
          written = true;
          state.writes++;
          state.rows[row-1] = value;
        },
        getFormula:() => state.insertedFormula || '',
        getValue:() => state.externalEdit ?? (state.mismatch && written ? '' : state.rows[row-1]),
      };
    },
  };
  const context = vm.createContext({
    PropertiesService:{getScriptProperties:() => ({getProperty:key => props[key]})},
    Session:{getActiveUser:() => ({getEmail:() => state.active}), getEffectiveUser:() => ({getEmail:() => state.effective})},
    LockService:{getScriptLock:() => ({
      tryLock() {if (state.locked) return false; state.locked = true; return true;},
      releaseLock() {state.locked = false;},
    })},
    Utilities:{getUuid:() => 'v-' + (state.writes + 1)},
    SpreadsheetApp:{
      openById(id) {
        state.opens++;
        assert(state.locked);
        assert.equal(id, 'test');
        return {getSheetByName:name => name === '大会概要_v1' ? sheet : null};
      },
      flush() {if (state.lost) throw new Error('private');},
    },
  });
  vm.runInContext(await bundle, context);
  function invoke(method, ...args) {
    context.params = JSON.stringify(args);
    return JSON.parse(JSON.stringify(vm.runInContext(method + '(...JSON.parse(params))', context)));
  }
  return {props,state, participation:(...args) => invoke("dashboardParticipation", ...args), read:() => invoke('dashboardRead'), write:(request=patch, target=ref) => invoke('dashboardPatch',target,request)};
}

test('deployed entry points check caller and execution identity before opening a spreadsheet', async () => {
  const {state,props,read,write} = await backend();
  for (const [active,effective,status] of [['',props.TEAM_EMAIL,401],['other@example.invalid',props.TEAM_EMAIL,403],
    [props.TEAM_EMAIL,'other@example.invalid',403]]) {
    state.active = active;
    state.effective = effective;
    assert.equal(read().status,status);
    assert.equal(write({...patch,role:'editor'}).status,status);
  }
  state.active = state.effective = props.TEAM_EMAIL;
  props.TEAM_EMAIL = '';
  assert.equal(read().status,403);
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
  const detail = run('detail').body.data.detail;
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
