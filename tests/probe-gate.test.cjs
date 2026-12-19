const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const {Resources} = require('../infra/aws/gas-probe.json');

test('private probe challenges missing and incorrect credentials and strips accepted credentials', () => {
  const header = 'Basic ' + Buffer.from('probe:example').toString('base64');
  const digest = crypto.createHash('sha256').update(header).digest('hex');
  const code = Resources.ProbeGate.Properties.FunctionCode['Fn::Sub'].replace('${HeaderDigest}', digest);
  const handler = vm.runInNewContext(code + '\nhandler', {require: name => {
    assert.equal(name, 'crypto');
    return crypto;
  }});
  for (const headers of [{}, {authorization:{value:'Basic wrong'}}]) {
    const result = handler({request:{uri:'/gas-check.html', headers}});
    assert.equal(result.statusCode, 401);
    assert.match(result.headers['www-authenticate'].value, /^Basic /);
    assert.equal(result.headers['cache-control'].value, 'no-store');
  }
  const request = {uri:'/assets/test.js', headers:{authorization:{value:header}}};
  assert.deepEqual(handler({request}), {uri:'/assets/test.js', headers:{}});
});
