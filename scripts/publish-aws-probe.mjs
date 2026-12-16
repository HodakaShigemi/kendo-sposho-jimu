import {createHash, randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, lstatSync, readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const stack = 'tournament-dashboard-probe';
const aws = (...args) => execFileSync('aws',
  ['--profile', 'portfolio', '--region', 'us-west-2', '--no-cli-pager', ...args],
  {encoding:'utf8', stdio:['ignore','pipe','inherit']}).trim();
const describe = (name) => JSON.parse(aws('cloudformation', 'describe-stacks',
  '--stack-name', name, '--output', 'json')).Stacks[0];
const output = (s, key) => s.Outputs.find(o => o.OutputKey === key).OutputValue;
const preview = describe('tournament-dashboard-preview');
const dir = join(homedir(), '.config', stack);
const file = join(dir, 'password');
mkdirSync(dir, {recursive:true, mode:0o700});
try {
  writeFileSync(file, randomBytes(24).toString('base64url') + '\n', {flag:'wx', mode:0o600});
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const stat = lstatSync(file);
assert(stat.isFile() && !(stat.mode & 0o077), 'Expected a private password file');
const password = readFileSync(file, 'utf8').trim();
assert(/^[A-Za-z0-9_-]{32}$/.test(password));
const auth = 'Basic ' + Buffer.from('probe:' + password).toString('base64');
const digest = createHash('sha256').update(auth).digest('hex');
console.log('Deploying', stack);
aws('cloudformation', 'deploy', '--stack-name', stack,
  '--template-file', 'infra/aws/gas-probe.json', '--parameter-overrides',
  'HeaderDigest=' + digest, '--no-fail-on-empty-changeset');
const probe = describe(stack);
const bucket = output(probe, 'ProbeBucket');
const url = output(probe, 'ProbeUrl');
assert(bucket.startsWith(stack + '-') && bucket !== output(preview, 'PreviewBucket'));
assert(/^https:\/\/[a-z0-9]+\.cloudfront\.net\/$/.test(url) && url !== output(preview, 'PreviewUrl'));
const origin = new URL(url).origin;
execFileSync('npm', ['run', 'build:probe'], {stdio:'inherit', env:{...process.env, PROBE_ORIGIN:origin}});
const root = 'web/probe-dist/';
assert.deepEqual(readdirSync(root).sort(), ['assets', 'gas-check.html']);
const assets = readdirSync(root + 'assets');
assert(assets.length === 1 && /^gas-check-[\w-]+\.js$/.test(assets[0]));
const keys = ['assets/' + assets[0], 'gas-check.html'];
for (const key of keys) {
  assert(lstatSync(root + key).isFile());
  const body = readFileSync(root + key, 'utf8');
  assert(!/上戸田|スポーツ少年団|@gmail|AKfy[\w-]{32}|[\w-]{12,}\.apps\.googleusercontent\.com|GOCSPX-|AKIA[A-Z0-9]{16}/i.test(body));
  assert(!body.includes(password) && !body.includes(auth));
}
assert(readFileSync(root + keys[0], 'utf8').includes(origin));
for (const key of keys) {
  aws('s3', 'cp', root + key, 's3://' + bucket + '/' + key, '--cache-control', 'no-store',
    '--content-type', key.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8');
}
for (const key of keys) {
  const target = url + key;
  const denied = await fetch(target, {redirect:'error'});
  assert.equal(denied.status, 401);
  const allowed = await fetch(target, {headers:{Authorization:auth}, redirect:'error'});
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await allowed.arrayBuffer()), readFileSync(root + key));
}
console.log('Verified:', url + 'gas-check.html');
console.log('Basic user: probe. Local password file:', file);
