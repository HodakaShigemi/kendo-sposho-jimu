const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');

test('build-time validators retain the Node schema rules without browser compilation', async () => {
  execFileSync(process.execPath, ['scripts/generate-validators.mjs']);
  const compiled = (await import('../web/.generated/validators.mjs')).validators;
  const runtime = (await import('../shared/schema-validators.mjs')).validators;
  assert.deepEqual([...compiled.keys()], [...runtime.keys()]);
  const read = name => JSON.parse(readFileSync(`contracts/fixtures/${name}.json`));
  const samples = [
    ['dashboardResponse', read('dashboard.valid')],
    ['patchRequest', read('patch.valid')],
    ['patchRequest', read('patch.invalid')],
    ['patchResponse', read('patch-response.valid')],
    ['errorResponse', read('error.valid')],
    ['participationSummary', read('participation.valid')],
    ['participationSummary', read('participation.missing')],
    ...['2027-02-29', '2028-02-29', '2027-12-32', '', '2027-01-01'].map(due => ['patchRequest', {version: 'v1', changes: {due}}]),
    ...['', '  ', 'x'.repeat(501), '仮の概要', '💡'.repeat(251)].map(summary => ['patchRequest', {version: 'v1', changes: {summary}}]),
    ['patchRequest', {version: 'v1', changes: {state: '不正'}}],
    ['patchRequest', {version: 'v1', changes: {summary: '仮', extra: '拒否'}}],
  ];
  for (const [name, value] of samples) assert.equal(compiled.get(name)(value), runtime.get(name)(value), JSON.stringify(value));
});
