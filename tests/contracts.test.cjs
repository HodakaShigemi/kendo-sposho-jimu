const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const shared = import('../shared/index.mjs');
const fixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, '../contracts/fixtures', name), 'utf8'));

test('all public contract examples validate, including success and failure envelopes', async () => {
  const {validateContract} = await shared;
  for (const [name, file] of [
    ['dashboardResponse', 'dashboard.valid.json'], ['patchRequest', 'patch.valid.json'],
    ['patchResponse', 'patch-response.valid.json'], ['errorResponse', 'error.valid.json'],
    ['participationSummary', 'participation.valid.json'], ['participationSummary', 'participation.missing.json']
  ]) assert.deepEqual(validateContract(name, fixture(file)), {valid: true, issues: []}, file);
  assert.equal(validateContract('patchRequest', fixture('patch.invalid.json')).valid, false);
});

test('patch validation rejects unknown/immutable fields, empty changes, blank required text and invalid states', async () => {
  const {validateContract} = await shared;
  for (const changes of [{}, {role: 'editor'}, {version: 'forged'}, {id: 'new'}, {summary: ' \n '}, {owner: '　'}, {state: '着手可'}, {next: null}]) {
    assert.equal(validateContract('patchRequest', {version: 'v1', changes}).valid, false, JSON.stringify(changes));
  }
  const request = {version: 'v1', changes: {summary: '概要', next: '', waiting: '', due: ''}};
  const before = structuredClone(request);
  assert.equal(validateContract('patchRequest', request).valid, true);
  assert.deepEqual(request, before);
});

test('calendar dates and canonical UTC timestamps are checked beyond their shape', async () => {
  const {validateContract} = await shared;
  for (const due of ['2027-02-29', '2028-02-30', '2027-04-31', '12/5', '2027-1-01']) {
    assert.equal(validateContract('patchRequest', {version: 'v1', changes: {due}}).valid, false, due);
  }
  assert.equal(validateContract('patchRequest', {version: 'v1', changes: {due: '2028-02-29'}}).valid, true);
  const task = fixture('dashboard.valid.json').data.tournaments[0].tasks[0];
  for (const updated of ['2027-02-29T00:00:00.000Z', '2027-11-20T00:00:00Z', '2027-11-20T09:00:00.000+09:00', '2027-11-20T00:00:60.000Z']) {
    assert.equal(validateContract('task', {...task, updated}).valid, false, updated);
  }
  assert.equal(validateContract('task', {...task, updated: ''}).valid, true);
});

test('editable text preserves the existing UTF-16 length limits, including emoji', async () => {
  const {validateContract} = await shared;
  for (const [field, limit] of Object.entries({summary: 500, next: 500, owner: 100, waiting: 100})) {
    assert.equal(validateContract('patchRequest', {version: 'v1', changes: {[field]: '剣'.repeat(limit)}}).valid, true);
    assert.equal(validateContract('patchRequest', {version: 'v1', changes: {[field]: '😀'.repeat(limit / 2)}}).valid, true);
    assert.equal(validateContract('patchRequest', {version: 'v1', changes: {[field]: '😀'.repeat(limit / 2) + '剣'}}).valid, false);
  }
});

test('JSON types are not coerced and non-JSON values/accessors are rejected without running getters', async () => {
  const {validateContract} = await shared;
  const summary = fixture('participation.valid.json');
  for (const targetCount of ['12', -1, 12.5, NaN, Infinity, undefined]) {
    assert.equal(validateContract('participationSummary', {...summary, targetCount}).valid, false);
  }
  let getterRan = false;
  const request = {version: 'v1', changes: {}};
  Object.defineProperty(request.changes, 'summary', {enumerable: true, get() {getterRan = true; return '概要';}});
  assert.equal(validateContract('patchRequest', request).valid, false);
  assert.equal(getterRan, false);
  assert.equal(validateContract('patchRequest', {version: 'v1', changes: {summary: new Date()}}).valid, false);
  const cyclic = {version: 'v1'};
  cyclic.changes = cyclic;
  assert.equal(validateContract('patchRequest', cyclic).valid, false);
});

test('viewer responses and participation-generated tasks cannot advertise forbidden edits', async () => {
  const {validateContract} = await shared;
  const response = fixture('dashboard.valid.json');
  response.data.user.role = 'viewer';
  assert.equal(validateContract('dashboardResponse', response).valid, false);
  for (const tournament of response.data.tournaments) for (const task of tournament.tasks) task.editableFields = [];
  assert.equal(validateContract('dashboardResponse', response).valid, true);
  const task = response.data.tournaments[0].tasks[0];
  task.source = 'participation';
  task.editableFields = ['owner', 'due'];
  assert.equal(validateContract('task', task).valid, true);
  task.editableFields.push('summary');
  assert.equal(validateContract('task', task).valid, false);
});

test('IDs identify a task within its tournament, with duplicates and cross-tournament references rejected', async () => {
  const {validateContract} = await shared;
  const response = fixture('dashboard.valid.json');
  // Both tournaments deliberately contain attendance, which is valid.
  assert.equal(validateContract('dashboardResponse', response).valid, true);
  const tournament = response.data.tournaments[0];
  tournament.tasks.push(structuredClone(tournament.tasks[0]));
  assert.equal(validateContract('tournament', tournament).valid, false);
  tournament.tasks.pop();
  tournament.tasks[0].tournamentId = 'newyear';
  assert.equal(validateContract('tournament', tournament).valid, false);
  const duplicate = fixture('dashboard.valid.json');
  duplicate.data.tournaments.push(structuredClone(duplicate.data.tournaments[0]));
  assert.equal(validateContract('dashboardResponse', duplicate).valid, false);
});

test('unsafe path IDs, missing required fields and inconsistent success flags are rejected', async () => {
  const {validateContract} = await shared;
  for (const taskId of ['', ' ', '.', '..', 'a/b', 'a\nb']) {
    assert.equal(validateContract('taskRef', {tournamentId: 'winter', taskId}).valid, false);
  }
  const task = fixture('dashboard.valid.json').data.tournaments[0].tasks[0];
  delete task.version;
  assert.equal(validateContract('task', task).valid, false);
  const response = fixture('patch-response.valid.json');
  response.data.changed = false;
  assert.equal(validateContract('patchResponse', response).valid, false);
});

test('attendance summary rejects unknown-as-zero, unresolved-ready mappings, and inconsistent totals', async () => {
  const {validateContract} = await shared;
  const missing = fixture('participation.missing.json');
  assert.equal(validateContract('participationSummary', {...missing, targetCount: 0}).valid, false);
  const summary = fixture('participation.valid.json');
  for (const delta of [
    {targetCount: 13}, {unmappedAnswerGroups: 1}, {answers: null},
    {rosterStatus: 'incomplete'}, {rosterStatus: 'missing'}
  ]) assert.equal(validateContract('participationSummary', {...summary, ...delta}).valid, false);
  const overflow = {...summary, targetCount: Number.MAX_SAFE_INTEGER, answers: {yes: Number.MAX_SAFE_INTEGER, maybe: 1, no: 0, unanswered: 0}};
  assert.equal(validateContract('participationSummary', overflow).valid, false);
});
