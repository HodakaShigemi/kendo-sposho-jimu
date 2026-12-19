const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../contracts/fixtures/dashboard.valid.json');

test('initial registration and legacy migration preserve data, renew versions and reject invalid batches', async () => {
  const {prepareDashboard} = await import('../scripts/prepare-dashboard.mjs');
  const input = structuredClone(fixture.data.tournaments);
  const task = input[0].tasks[0];
  delete task.source;
  delete task.editableFields;
  task.summary = '改行\nとタブ\tを保持';
  const [header,first,second,empty] = prepareDashboard(input).split('\n');
  assert.equal(header,'DASHBOARD-V1');
  assert.equal(empty,'');
  const saved = JSON.parse(first).tasks[0];
  assert.equal(saved.summary,task.summary);
  assert.equal(saved.source,'manual');
  assert.notEqual(saved.version,task.version);
  assert.equal(JSON.parse(second).tasks[0].source,'participation');
  assert.throws(()=>prepareDashboard([...input,input[0]]));
  for (const change of [{due:'2027-02-29'}, {id:'equipment'}, {dependsOn:['team']}, {dependsOn:['missing']}]) {
    const copy = structuredClone(input);
    Object.assign(copy[0].tasks[0],change);
    assert.throws(()=>prepareDashboard(copy));
  }
  for (let i=0;i<150;i++) input[0].tasks.push({...task,id:'item'+i,summary:'あ'.repeat(500)});
  assert.throws(()=>prepareDashboard(input),/上限/);
});
