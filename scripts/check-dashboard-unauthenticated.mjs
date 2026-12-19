// Manual check for the dedicated test deployment. Never send credentials or log returned data.
import {parseArgs} from 'node:util';

const {values} = parseArgs({options:{'require-no-store':{type:'boolean'}}});
let missingNoStore = false;
const id = process.env.VITE_GAS_DEPLOYMENT_ID;
if (!/^AKfy[\w-]{45,}$/.test(id ?? '')) {
  console.error('検証専用の VITE_GAS_DEPLOYMENT_ID を指定してください。');
  process.exit(1);
}

const checks = [
  ['dashboardRead', []],
  ['dashboardParticipation', ['detail', {tournamentId:'newyear', taskId:'attendance'}]],
  // Do not submit a usable update, even if authentication is misconfigured.
  ['dashboardPatch', [{tournamentId:'winter', taskId:'equipment'}, {version:'verification-invalid', changes:{}}]],
];

for (const [method, parameters] of checks) {
  try {
    const response = await fetch('https://script.googleapis.com/v1/scripts/' + id + ':run', {
      method:'POST', credentials:'omit', redirect:'error', cache:'no-store',
      headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(15000),
      body:JSON.stringify({function:method, devMode:false, parameters}),
    });
    const error = response.status === 401 ? (await response.json()).error : undefined;
    if (error?.status !== 'UNAUTHENTICATED' ||
        !error.details?.some(item => item.reason === 'CREDENTIALS_MISSING')) {
      console.error(method, response.status, '未認証による拒否を確認できません。');
      process.exitCode = 1;
      break;
    }
    // Only inspect Google's HTTP response. The script's JSON cannot set this header.
    const policy = response.headers.get('Cache-Control');
    const noStore = policy?.replace(/"(?:[^"\\]|\\.)*"/g,'""').split(',')
      .some(part => part.trim().toLowerCase() === 'no-store');
    if (!noStore) missingNoStore = true;
    const status = policy === null ? 'ヘッダーなし' : noStore ? 'no-store あり' : 'no-store なし';
    console.log(method, '401 UNAUTHENTICATED CREDENTIALS_MISSING', 'Cache-Control', status);
  } catch {
    console.error(method, '通信または応答の確認に失敗しました。');
    process.exitCode = 1;
    break;
  }
}
if (!process.exitCode && missingNoStore && values['require-no-store']) process.exitCode = 2;
