// Verification only: this branch must never be merged into main.
const {test} = require('node:test');
const assert = require('node:assert/strict');
test('required CI checks block a failing pull request', () => {
  assert.fail('Intentional failure to verify main branch protection');
});
