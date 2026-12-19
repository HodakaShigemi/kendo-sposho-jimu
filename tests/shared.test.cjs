const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const shared = import('../shared/index.mjs');
const fixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, '../contracts/fixtures', name), 'utf8'));
const dashboard = () => fixture('dashboard.valid.json');
const ref = {tournamentId: 'winter', taskId: 'equipment'};
const find = (response, reference = ref) => response.body.data.tournaments.find(t => t.id === reference.tournamentId).tasks.find(t => t.id === reference.taskId);
const clock = () => '2027-11-21T01:02:03.000Z';
async function expectError(response, status, code) {
  const {assertContract} = await shared;
  assert.equal(response.status, status);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.error.code, code);
  assert.equal(Object.hasOwn(response.body, 'data'), false);
  assertContract('errorResponse', response.body);
}

test('parallel work, reply waits, dependencies, completion and not-applicable work are classified without mutation', async () => {
  const {analyzeTournament} = await shared;
  const tournament = dashboard().data.tournaments[0];
  const before = structuredClone(tournament);
  const result = analyzeTournament(tournament);
  assert.deepEqual(result.counts, {ready: 1, reply: 1, blocked: 1, done: 2});
  assert.deepEqual(result.tasks.map(t => [t.id, t.kind]), [['attendance', 'reply'], ['team', 'blocked'], ['equipment', 'ready'], ['judges', 'done'], ['helpers', 'done']]);
  assert.deepEqual(result.tasks[1].blockerIds, ['attendance']);
  assert.deepEqual(tournament, before);
  tournament.tasks[0].state = '完了';
  assert.equal(analyzeTournament(tournament).tasks[1].label, '着手可');
  assert.equal(tournament.tasks[1].state, '未着手');
});

test('dependency waits take precedence over reply waits, while completed/NA dependencies release work', async () => {
  const {analyzeTournament} = await shared;
  const tournament = dashboard().data.tournaments[0];
  const team = tournament.tasks[1];
  team.state = '返答待ち';
  team.waiting = '監督';
  assert.equal(analyzeTournament(tournament).tasks[1].kind, 'blocked');
  tournament.tasks[0].state = '対象外';
  assert.equal(analyzeTournament(tournament).tasks[1].kind, 'reply');
  assert.equal(team.waiting, '監督');
  team.state = '完了';
  tournament.tasks[0].state = '対応中';
  assert.equal(analyzeTournament(tournament).tasks[1].kind, 'done');
});

test('missing dependencies, self-references and multi-task cycles fail rather than reporting ready', async () => {
  const {analyzeTournament, ContractValidationError} = await shared;
  for (const mode of ['missing', 'self', 'cycle']) {
    const tournament = dashboard().data.tournaments[0];
    tournament.tasks[0].dependsOn = [mode === 'missing' ? 'unknown' : mode === 'self' ? 'attendance' : 'team'];
    assert.throws(() => analyzeTournament(tournament), ContractValidationError, mode);
  }
  const tournament = dashboard().data.tournaments[0];
  tournament.tasks.reverse();
  assert.deepEqual(analyzeTournament(tournament).tasks.map(t => t.id), tournament.tasks.map(t => t.id));
});

test('missing/incomplete rosters keep counts unknown; maybe is answered but not decided', async () => {
  const {assessParticipation} = await shared;
  const missing = fixture('participation.missing.json');
  assert.deepEqual(assessParticipation(missing), {kind: 'needs-roster', answeredCount: null, unansweredCount: null, undecidedCount: null, canComplete: false});
  assert.deepEqual(assessParticipation({...missing, rosterStatus: 'incomplete', targetCount: 12}), {kind: 'needs-mapping', answeredCount: null, unansweredCount: null, undecidedCount: null, canComplete: false});
  assert.deepEqual(assessParticipation(fixture('participation.valid.json')), {kind: 'waiting', answeredCount: 9, unansweredCount: 3, undecidedCount: 1, canComplete: false});
});

test('completion eligibility requires nonzero targets, a confirmed import, and no unanswered or maybe responses', async () => {
  const {assessParticipation} = await shared;
  const summary = {...fixture('participation.valid.json'), answers: {yes: 10, maybe: 0, no: 2, unanswered: 0}};
  assert.equal(assessParticipation(summary).canComplete, true);
  const notImported = assessParticipation({...summary, lastImportedAt: ''});
  assert.equal(notImported.canComplete, false);
  assert.equal(notImported.kind, 'needs-import');
  assert.equal(assessParticipation({...summary, answers: {yes: 10, maybe: 1, no: 1, unanswered: 0}}).canComplete, false);
  assert.equal(assessParticipation({...summary, targetCount: 0, answers: {yes: 0, maybe: 0, no: 0, unanswered: 0}}).canComplete, false);
});

test('mock returns independent copies and derives editing metadata from the current role', async () => {
  const {createDashboardMock} = await shared;
  const seed = dashboard();
  seed.data.tournaments[0].tasks[0].editableFields = [];
  const mock = createDashboardMock({tournaments: seed.data.tournaments});
  seed.data.tournaments[0].tasks[0].summary = '変更';
  const first = await mock.loadDashboard();
  assert.equal(first.status, 200);
  assert.equal(first.headers['Cache-Control'], 'no-store');
  assert.equal(first.body.data.tournaments[0].tasks[0].editableFields.length, 7);
  first.body.data.tournaments[0].tasks[0].summary = '外部から変更';
  assert.notEqual((await mock.loadDashboard()).body.data.tournaments[0].tasks[0].summary, '外部から変更');
  mock.setSession({user: {uid: 'sample-viewer', displayName: '閲覧用', role: 'viewer'}});
  await expectError(await mock.loadDashboard(), 403, 'FORBIDDEN');
  mock.setSession({user: {uid: 'other', displayName: '', role: 'editor'}});
  await expectError(await mock.loadDashboard(), 403, 'FORBIDDEN');
  await expectError(await mock.updateTask(ref, fixture('patch.valid.json')), 403, 'FORBIDDEN');
});

test('successful patch changes only the target and returns a new opaque version and server timestamp', async () => {
  const {createDashboardMock, assertContract} = await shared;
  const mock = createDashboardMock({now: clock});
  const before = await mock.loadDashboard();
  const request = fixture('patch.valid.json');
  const response = await mock.updateTask(ref, request);
  assert.equal(response.status, 200);
  assertContract('patchResponse', response.body);
  assert.equal(response.body.data.changed, true);
  assert.equal(response.body.data.stateChanged, true);
  const task = response.body.data.task;
  assert.equal(task.state, '完了');
  assert.equal(task.updated, clock());
  assert.notEqual(task.version, request.version);
  const after = await mock.loadDashboard();
  const expected = structuredClone(before);
  const position = expected.body.data.tournaments[0].tasks.findIndex(t => t.id === ref.taskId);
  expected.body.data.tournaments[0].tasks[position] = structuredClone(task);
  assert.deepEqual(after, expected);
  response.body.data.task.summary = '外部から変更';
  assert.notEqual(find(await mock.loadDashboard()).summary, '外部から変更');
});

test('stale identical retries are no-ops, while stale different changes conflict and preserve saved data', async () => {
  const {createDashboardMock} = await shared;
  const mock = createDashboardMock({now: clock});
  const request = fixture('patch.valid.json');
  const saved = await mock.updateTask(ref, request);
  const retried = await mock.updateTask(ref, request);
  assert.equal(retried.status, 200);
  assert.equal(retried.body.data.changed, false);
  assert.equal(retried.body.data.stateChanged, false);
  assert.deepEqual(retried.body.data.task, saved.body.data.task);
  await expectError(await mock.updateTask(ref, {...request, changes: {summary: '別の内容'}}), 409, 'VERSION_CONFLICT');
  assert.deepEqual(find(await mock.loadDashboard()), saved.body.data.task);
});

test('text is trimmed, omitted fields remain, and summary-only saves do not report a state change', async () => {
  const {createDashboardMock} = await shared;
  const mock = createDashboardMock({now: clock});
  const before = find(await mock.loadDashboard());
  const response = await mock.updateTask(ref, {version: before.version, changes: {summary: '  更新後の概要  ', next: ''}});
  assert.equal(response.body.data.task.summary, '更新後の概要');
  assert.equal(response.body.data.task.owner, before.owner);
  assert.equal(response.body.data.task.next, '');
  assert.equal(response.body.data.changed, true);
  assert.equal(response.body.data.stateChanged, false);
});

test('authorization is checked before request validation, with no business data in denied responses', async () => {
  const {createDashboardMock} = await shared;
  const mock = createDashboardMock({user: null});
  await expectError(await mock.loadDashboard(), 401, 'UNAUTHENTICATED');
  await expectError(await mock.updateTask(null, null), 401, 'UNAUTHENTICATED');
  mock.setSession({user: {uid: 'sample-viewer', displayName: '', role: 'viewer'}});
  await expectError(await mock.updateTask(null, null), 403, 'FORBIDDEN');
  mock.setSession({user: dashboard().data.user, allowed: false});
  await expectError(await mock.loadDashboard(), 403, 'FORBIDDEN');
  await expectError(await mock.updateTask(ref, fixture('patch.valid.json')), 403, 'FORBIDDEN');
});

test('invalid/unknown patches and missing targets return safe errors without writing', async () => {
  const {createDashboardMock} = await shared;
  const mock = createDashboardMock();
  const before = await mock.loadDashboard();
  await expectError(await mock.updateTask(ref, fixture('patch.invalid.json')), 400, 'VALIDATION_ERROR');
  await expectError(await mock.updateTask({...ref, taskId: 'missing'}, fixture('patch.valid.json')), 404, 'NOT_FOUND');
  await expectError(await mock.updateTask(ref, {version: 'v1', changes: {source: 'manual'}}), 400, 'VALIDATION_ERROR');
  assert.deepEqual(await mock.loadDashboard(), before);
});

test('participation-generated fields are read-only; owner/deadline remain editable', async () => {
  const {createDashboardMock} = await shared;
  const seed = dashboard();
  const task = seed.data.tournaments[0].tasks[2];
  task.source = 'participation';
  task.editableFields = []; // Do not trust seed/UI metadata as authorization.
  const mock = createDashboardMock({tournaments: seed.data.tournaments, now: clock});
  assert.deepEqual(find(await mock.loadDashboard()).editableFields, ['owner', 'due', 'priority']);
  for (const changes of [{state: '完了'}, {summary: '書き換え'}, {next: ''}, {waiting: ''}]) {
    await expectError(await mock.updateTask(ref, {version: task.version, changes}), 400, 'VALIDATION_ERROR');
  }
  const response = await mock.updateTask(ref, {version: task.version, changes: {owner: '新しい担当', due: '2027-12-03'}});
  assert.equal(response.status, 200);
  assert.equal(response.body.data.task.summary, task.summary);
  assert.equal(response.body.data.task.owner, '新しい担当');
});

test('failure before commit leaves data untouched and failure after commit can be recovered by read and identical retry', async () => {
  const {createDashboardMock} = await shared;
  const mock = createDashboardMock({now: clock});
  const before = await mock.loadDashboard();
  const request = fixture('patch.valid.json');
  mock.failNext('updateTask');
  await expectError(await mock.updateTask(ref, request), 503, 'TEMPORARILY_UNAVAILABLE');
  assert.deepEqual(await mock.loadDashboard(), before);
  mock.failNext('updateTask', {afterCommit: true});
  await expectError(await mock.updateTask(ref, request), 503, 'TEMPORARILY_UNAVAILABLE');
  const saved = find(await mock.loadDashboard());
  assert.equal(saved.state, '完了');
  const retried = await mock.updateTask(ref, request);
  assert.equal(retried.body.data.changed, false);
  assert.deepEqual(retried.body.data.task, saved);
  mock.failNext('loadDashboard');
  await expectError(await mock.loadDashboard(), 503, 'TEMPORARILY_UNAVAILABLE');
  assert.equal((await mock.loadDashboard()).status, 200);
});

test('internal clock failure returns a safe error and does not partially write', async () => {
  const {createDashboardMock} = await shared;
  for (const now of [() => 'invalid', () => {throw new Error('private internal detail');}]) {
    const mock = createDashboardMock({now});
    const before = await mock.loadDashboard();
    const response = await mock.updateTask(ref, fixture('patch.valid.json'));
    await expectError(response, 500, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(response).includes('private internal detail'));
    assert.deepEqual(await mock.loadDashboard(), before);
  }
});

test('competing changes to the same version permit one save, and repeated task IDs in other tournaments stay isolated', async () => {
  const {createDashboardMock} = await shared;
  const mock = createDashboardMock({now: clock});
  const before = await mock.loadDashboard();
  const version = find(before).version;
  const responses = await Promise.all([
    mock.updateTask(ref, {version, changes: {summary: '変更A'}}),
    mock.updateTask(ref, {version, changes: {summary: '変更B'}})
  ]);
  assert.deepEqual(responses.map(r => r.status), [200, 409]);
  const attendanceRef = {tournamentId: 'newyear', taskId: 'attendance'};
  const attendance = find(before, attendanceRef);
  const response = await mock.updateTask(attendanceRef, {version: attendance.version, changes: {owner: '新春大会の担当'}});
  assert.equal(response.status, 200);
  const after = await mock.loadDashboard();
  assert.deepEqual(find(after, {tournamentId: 'winter', taskId: 'attendance'}), find(before, {tournamentId: 'winter', taskId: 'attendance'}));
});
