import {validateContract, type DashboardApi, type ApiResult, type DashboardData, type PatchData} from '../../shared/index.mjs';
import {requestToken} from './google-token';

const client = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const deployment = import.meta.env.VITE_GAS_DEPLOYMENT_ID;
let token = '';
let generation = 0;

export const connection = {
  async login() {
    const current = ++generation;
    token = '';
    const granted = await requestToken(client);
    if (current !== generation) throw new Error('接続を終了しました。');
    token = granted;
  },
  clear() {generation++; token = '';},
};
window.addEventListener('pagehide', connection.clear);

async function call<T>(method: 'dashboardRead' | 'dashboardPatch', parameters: unknown[]): Promise<ApiResult<T>> {
  if (!token) throw new Error('Google に再接続してください。入力は保持しています。');
  if (!navigator.onLine) throw new Error('通信できません。接続を確認してください。');
  const current = generation;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const uncertain = new Error(method === 'dashboardRead' ? '大会情報を読み込めません。' :
    '保存結果は未確認です。最新情報を確認してください。');
  try {
    const response = await fetch('https://script.googleapis.com/v1/scripts/' + deployment + ':run', {
      method:'POST', cache:'no-store', credentials:'omit', redirect:'error', signal:controller.signal,
      headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
      body:JSON.stringify({function:method, devMode:false, parameters}),
    }).catch(() => {throw uncertain;});
    if (current !== generation) throw uncertain;
    if ([401,403].includes(response.status)) {
      connection.clear();
      throw new Error('アクセスできません。許可された Google アカウントで再接続してください。');
    }
    if (!response.ok) throw uncertain;
    const operation = await response.json().catch(() => {throw uncertain;});
    const value = operation?.response?.result;
    if (generation !== current || operation?.done !== true || operation.error ||
        value?.headers?.['Cache-Control'] !== 'no-store') throw uncertain;
    if (value.body?.ok === false && validateContract('errorResponse', value.body).valid) {
      const code = value.body.error.code;
      if (code === 'UNAUTHENTICATED' || code === 'FORBIDDEN') connection.clear();
      return value;
    }
    const schema = method === 'dashboardRead' ? 'dashboardResponse' : 'patchResponse';
    if (value.status !== 200 || !validateContract(schema, value.body).valid) throw uncertain;
    return value;
  } finally {clearTimeout(timer);}
}

export const api: DashboardApi = {
  loadDashboard: () => call<DashboardData>('dashboardRead', []),
  async updateTask(ref, request) {
    const result = await call<PatchData>('dashboardPatch', [ref, request]);
    if (result.body.ok) {
      const {task, changed} = result.body.data;
      if (task.id !== ref.taskId || task.tournamentId !== ref.tournamentId ||
          (changed && task.version === request.version) ||
          Object.entries(request.changes).some(([key, value]) => task[key as keyof typeof task] !== value.trim())) {
        throw new Error('保存結果が入力と一致しません。最新情報を確認してください。');
      }
    }
    return result;
  },
};
