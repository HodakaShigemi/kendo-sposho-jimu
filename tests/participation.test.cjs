const {test, before} = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../contracts/fixtures/dashboard.valid.json');
let createDashboardMock, assessParticipation, readCSV, suggestions;
before(async () => {
  ({createDashboardMock, assessParticipation} = await import('../shared/index.mjs'));
  ({readCSV, suggestions} = await import('../shared/chouseisan.mjs'));
});
const ref = {tournamentId: 'winter', taskId: 'attendance'};
const input = {
  csv: '\uFEFF試合\r\n"説明\n二行目"\r\n日程,仮名Ａ,兄弟,対象外\r\n2/13,○,△,×\r\n2/14,×,○,\r\nコメント,"内緒,相談","係\n条件",\r\n',
  dateIndex: 0,
  roster: ['仮名A', '仮名B', '仮名C', '仮名D'].map((name, i) => ({name, id: String(i)})),
  mapping: [{ids: ['0']}, {ids: ['1', '2']}, {ids: [], ignore: true}],
};
function mock(options = {}) {
  const tournaments = structuredClone(fixture.data.tournaments);
  for (const tournament of tournaments) {
    Object.assign(tournament.tasks[0], {source: 'participation', editableFields: ['owner', 'due']});
  }
  return createDashboardMock({tournaments, ...options});
}
async function preview(service, changes = {}) {
  const result = await service.preview(ref, {...input, ...changes});
  assert.equal(result.status, 200);
  return result.body.data.summary;
}

test('prototype handles quoted CSV, yearless dates, siblings and ambiguous matching', () => {
  const data = readCSV(input.csv);
  assert.equal(data.dates[0][0], '2/13');
  assert.deepEqual(data.comments, ['内緒,相談', '係\n条件', '']);
  assert.deepEqual(suggestions(data.names, input.roster), [['0'], [], []]);
  assert.deepEqual(suggestions(['仮名A', '仮名Ａ'], input.roster), [[], []]);
  assert.deepEqual(suggestions(['仮名A'], [...input.roster, {id: '5', name: '仮名A'}]), [[]]);
  assert.throws(() => readCSV('大会\n日程,甲\n日,○,×'));
  assert.throws(() => readCSV('"未完'));
});

test('unknown counts stay null and invalid imports leave the dashboard untouched', async () => {
  const api = mock();
  const service = api.participation;
  const original = await api.loadDashboard();
  for (const [changes, kind] of [[{roster: [], mapping: []}, 'needs-roster'], [{mapping: []}, 'needs-mapping']]) {
    const summary = await preview(service, changes);
    assert.equal(summary.answers, null);
    assert.equal(assessParticipation(summary).kind, kind);
    assert.equal((await service.confirm(ref, {...input, ...changes, version: summary.version})).status, 400);
  }
  for (const changes of [{dateIndex: -1}, {roster: [...input.roster, input.roster[0]]},
    {mapping: [{ids: ['0']}, {ids: ['0']}, {ignore: true}]},
    {csv: input.csv.replace('△', '?')}, {mapping: [{ids: ['0'], ignore: true}]}]) {
    assert.equal((await service.preview(ref, {...input, ...changes})).status, 400);
  }
  assert.equal((await service.get(ref)).body.data.summary, null);
  assert.deepEqual(await api.loadDashboard(), original);
});

test('preview is separate, confirmation regenerates counts and keeps private details out of responses', async () => {
  const api = mock();
  const service = api.participation;
  const summary = await preview(service);
  assert.deepEqual(summary.answers, {yes: 1, maybe: 2, no: 0, unanswered: 1});
  assert.equal(assessParticipation(summary).kind, 'needs-import');
  assert.equal((await service.get(ref)).body.data.summary, null);
  const saved = await service.confirm(ref, {...input, version: summary.version, answers: {yes: 999}});
  const data = saved.body.data;
  assert.deepEqual(data.summary.answers, summary.answers);
  assert.equal(data.task.state, '返答待ち');
  assert.match(data.task.next, /△/);
  assert.equal(data.task.version, data.summary.version);
  const dashboard = await api.loadDashboard();
  assert.deepEqual(dashboard.body.data.tournaments[0].tasks[0], data.task);
  assert.doesNotMatch(JSON.stringify([saved, dashboard, await service.get(ref)]), /仮名|兄弟|内緒|条件|二行目/);
  assert.equal((await service.get({...ref, tournamentId: 'newyear'})).body.data.summary, null);
  const patch = await api.updateTask(ref, {version: data.task.version, changes: {owner: '担当乙', due: '2028-01-01'}});
  const again = await service.confirm(ref, {...input, dateIndex: 1, version: patch.body.data.task.version});
  assert.equal(again.body.data.task.owner, '担当乙');
  assert.equal(again.body.data.task.due, '2028-01-01');
  assert.deepEqual(again.body.data.summary.answers, {yes: 2, maybe: 0, no: 1, unanswered: 1});
  assert.equal((await api.updateTask(ref, {version: again.body.data.task.version, changes: {state: '完了'}})).status, 400);
});

test('undecided responses prevent completion even with no unanswered members', async () => {
  const service = mock().participation;
  const request = {...input, roster: input.roster.slice(0, 3), version: (await preview(service)).version};
  const first = (await service.confirm(ref, request)).body.data;
  assert.equal(assessParticipation(first.summary).canComplete, false);
  assert.equal(first.task.state, '返答待ち');
  const last = (await service.confirm(ref, {...request, version: first.task.version, dateIndex: 1})).body.data;
  assert.equal(assessParticipation(last.summary).canComplete, true);
  assert.equal(last.task.state, '対応中');
});

test('failed commits, retries and concurrent edits preserve the current version', async () => {
  const api = mock();
  const service = api.participation;
  const request = {...input, version: (await preview(service)).version};
  api.failNext('confirmParticipation');
  assert.equal((await service.confirm(ref, request)).status, 503);
  assert.equal((await service.get(ref)).body.data.summary, null);
  api.failNext('confirmParticipation', {afterCommit: true});
  assert.equal((await service.confirm(ref, request)).status, 503);
  const current = (await service.get(ref)).body.data;
  const retry = await service.confirm(ref, request);
  assert.deepEqual(retry.body.data, {...current, changed: false});
  assert.equal((await service.confirm(ref, {...request, dateIndex: 1})).status, 409);
  assert.deepEqual((await service.get(ref)).body.data, current);
  const broken = mock({now: () => 'invalid'});
  assert.equal((await broken.participation.confirm(ref, request)).status, 500);
  assert.equal((await broken.participation.get(ref)).body.data.summary, null);
});

test('mock limits participation operations to connected tasks and authorized editors', async () => {
  const api = mock();
  assert.equal((await api.participation.preview({...ref, taskId: 'team'}, input)).status, 404);
  for (const [user, status] of [[{uid: 'viewer', displayName: '閲覧', role: 'viewer'}, 403], [null, 401]]) {
    api.setSession({user});
    for (const method of ['preview', 'confirm', 'get', 'detail']) {
      assert.equal((await api.participation[method](ref, input)).status, status);
    }
  }
});
