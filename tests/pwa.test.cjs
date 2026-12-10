const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
function worker() {
  const handlers = {}, deleted = [];
  const sandbox = {
    self: {location: {origin: 'https://dashboard.example'}, addEventListener: (name, fn) => {handlers[name] = fn;}},
    URL, fetch: () => {throw new Error('Unexpected network access');},
    caches: {
      keys: async () => ['kamiken-static-old', 'another-app', 'kamiken-static-test'],
      delete: async key => {deleted.push(key);},
      open: async () => ({match: async path => ({path})}),
    },
  };
  vm.runInNewContext(readFileSync('web/service-worker.js', 'utf8').replace('__CACHE_NAME__', '"kamiken-static-test"').replace('__STATIC_URLS__', '["/index.html","/assets/app.js"]'), sandbox);
  return {handlers, deleted};
}
test('worker leaves API, login, queries, authorization, cross-origin and writes to the network', () => {
  const {handlers} = worker();
  const requests = [
    ['https://dashboard.example/api/v1/dashboard', 'GET'],
    ['https://dashboard.example/login', 'GET'],
    ['https://dashboard.example/?token=private', 'GET', 'navigate'],
    ['https://dashboard.example/assets/app.js?v=private', 'GET'],
    ['https://dashboard.example/index.html', 'GET', 'navigate', true],
    ['https://other.example/assets/app.js', 'GET'],
    ['https://dashboard.example/index.html', 'POST', 'navigate'],
    ['https://dashboard.example/unknown', 'GET', 'navigate'],
  ];
  for (const [url, method, mode = 'cors', auth = false] of requests) {
    handlers.fetch({request: {url, method, mode, headers: {has: () => auth}}, respondWith: () => assert.fail('must not intercept ' + url)});
  }
});
test('worker serves only exact enumerated assets and root shell, and removes only its old caches', async () => {
  const {handlers, deleted} = worker();
  for (const [pathname, mode, expected] of [['/', 'navigate', '/index.html'], ['/index.html', 'navigate', '/index.html'], ['/assets/app.js', 'cors', '/assets/app.js']]) {
    let response;
    handlers.fetch({request: {url: 'https://dashboard.example' + pathname, method: 'GET', mode, headers: {has: () => false}}, respondWith: promise => {response = promise;}});
    assert.equal((await response).path, expected);
  }
  let activation;
  handlers.activate({waitUntil: promise => {activation = promise;}});
  await activation;
  assert.deepEqual(deleted, ['kamiken-static-old']);
});
