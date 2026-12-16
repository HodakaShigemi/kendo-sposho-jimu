// Add the connected build to the existing private probe, leaving the counter and public mock untouched.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {lstatSync,readFileSync,readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const stack = 'tournament-dashboard-probe';
const aws = (...args) => execFileSync('aws',['--profile','portfolio','--region','us-west-2',
  '--no-cli-pager',...args],{encoding:'utf8'}).trim();
const info = JSON.parse(aws('cloudformation','describe-stacks','--stack-name',stack,'--output','json')).Stacks[0];
assert(['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(info.StackStatus));
const outputs = Object.fromEntries(info.Outputs.map(o=>[o.OutputKey,o.OutputValue]));
const {ProbeBucket:bucket,ProbeUrl:url} = outputs;
assert(bucket.startsWith(stack+'-') && /^https:\/\/[a-z0-9]+\.cloudfront\.net\/$/.test(url));
const block = JSON.parse(aws('s3api','get-public-access-block','--bucket',bucket,'--output','json')).PublicAccessBlockConfiguration;
for (const flag of ['BlockPublicAcls','IgnorePublicAcls','BlockPublicPolicy','RestrictPublicBuckets']) assert.equal(block[flag],true);
assert.equal(JSON.parse(aws('s3api','get-bucket-policy-status','--bucket',bucket,'--output','json')).PolicyStatus.IsPublic,false);
const file = join(homedir(),'.config',stack,'password');
const stat = lstatSync(file);
assert(stat.isFile() && !(stat.mode & 0o077));
const password = readFileSync(file,'utf8').trim();
assert(/^[\w-]{32}$/.test(password));
const auth = 'Basic '+Buffer.from('probe:'+password).toString('base64');
async function verify(key, bytes) {
  const target = url+key;
  const denied = await fetch(target,{redirect:'error'});
  assert.equal(denied.status,401,key);
  const allowed = await fetch(target,{headers:{Authorization:auth},redirect:'error'});
  assert.equal(allowed.status,200,key);
  assert.equal(allowed.headers.get('cache-control'),'no-store',key);
  if (bytes) assert(Buffer.from(await allowed.arrayBuffer()).equals(bytes),key);
}
await verify('gas-check.html');
const root = 'web/connected-dist/';
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.webmanifest':'application/manifest+json','.png':'image/png'};
const keys = readdirSync(root,{recursive:true}).filter(key=>!lstatSync(root+key).isDirectory());
const files = new Map();
for (const key of keys) {
  assert(/^(connected\.html|connected\.webmanifest|connected\/icons\/(icon-192|icon-512|maskable-512|apple-touch-icon)\.png|assets\/(google-api|connected|shared)-[\w-]+\.(js|css))$/.test(key),key);
  assert(lstatSync(root+key).isFile());
  const bytes = readFileSync(root+key);
  assert(!bytes.includes(password) && !bytes.includes(auth));
  assert(!/上戸田|スポーツ少年団|@gmail|GOCSPX-|AKIA[A-Z0-9]{16}|ya29\.|BEGIN PRIVATE KEY/i.test(bytes.toString()),key);
  files.set(key,bytes);
}
assert.equal(JSON.parse(files.get('connected.webmanifest')).start_url,'/connected.html');
assert(files.has('connected.html') && keys.some(k=>k.startsWith('assets/google-api-')));
async function publish(key) {
  assert.equal((await fetch(url+key,{redirect:'error'})).status,401,key);
  aws('s3','cp',root+key,'s3://'+bucket+'/'+key,'--cache-control','no-store','--content-type',types[extname(key)]);
  await verify(key,files.get(key));
  console.log('Verified',key);
}
// Switch the entry point only after all assets have been verified.
for (const key of keys) if (key !== 'connected.html') await publish(key);
await publish('connected.html');
console.log('Verified:',url+'connected.html');
