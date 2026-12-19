import {matchesAnswers, matchesParticipationTask, isSurveyUrl, validateContract, type ParticipationService, type TaskRef, type DashboardApi, type ApiResult, type DashboardData, type PatchData, type PatchRequest} from '../../shared/index.mjs';
import {requestToken} from './google-token';

const client = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const deployment = import.meta.env.VITE_GAS_DEPLOYMENT_ID;
let token = '';
let generation = 0;
const cacheChecks = new Map<string, string>();

function clearChecks() {
  cacheChecks.clear();
  const panel = document.querySelector('[data-cache]');
  if (panel) panel.textContent = '未接続';
}

export const connection = {
  async login() {
    const current = ++generation;
    token = '';
    clearChecks();
    const granted = await requestToken(client);
    if (current !== generation) throw new Error('接続を終了しました。');
    token = granted;
  },
  clear() {generation++; token = ''; clearChecks();},
};

type Method = 'dashboardRead' | 'dashboardPatch' | 'dashboardParticipation';

// Never copy request parameters, credentials or response data into the diagnostic panel.
function recordCheck(method:Method, scope:string, response:Response | undefined, outcome:string) {
  const panel = document.querySelector('[data-cache]');
  if (!panel) return;
  const policy = response?.headers.get('Cache-Control');
  // A quoted field list such as private="X-One, no-store, X-Two" is one directive.
  const directives = policy?.replace(/"(?:[^"\\]|\\.)*"/g,'""').split(',');
  // Cache-Control is CORS-safelisted. A missing header on a readable response is observable.
  const readable = response?.type === 'basic' || response?.type === 'cors';
  const status = !directives ? (readable ? 'ヘッダーなし' : '取得できません') :
    directives.some(part=>part.trim().toLowerCase()==='no-store') ? 'no-store あり' : 'no-store なし';
  const http = response ? 'HTTP '+response.status : '応答なし';
  cacheChecks.set(method + scope,[method,http,scope,'Cache-Control '+status,outcome].filter(Boolean).join(' · '));
  panel.textContent = Array.from(cacheChecks.values()).join('\n');
}

async function call<T>(method:Method, parameters:unknown[]):Promise<ApiResult<T>> {
  const current = generation;
  const scope = method === 'dashboardParticipation' ? String(parameters[0]) : '';
  let response:Response | undefined;
  let outcome = '結果未確認';
  try {
    const result = await request<T>(method,parameters,res=>{response = res;});
    outcome = result.body.ok ? '成功' : '処理失敗';
    return result;
  } finally {
    // Login, logout and access denial invalidate the previous session's diagnostics.
    if (current === generation && token) recordCheck(method,scope,response,outcome);
  }
}

async function request<T>(method:Method, parameters:unknown[], received:(res:Response)=>void):Promise<ApiResult<T>> {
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
    received(response);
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
    if (method === 'dashboardParticipation') {
      const [op, ref] = parameters as [string, TaskRef];
      const data = value.body?.data;
      if (value.status !== 200 || value.body?.ok !== true || !data) throw uncertain;
      const {task, summary, detail} = data;
      if (op !== 'preview' && (!validateContract('task', task).valid || task.source !== 'participation' ||
          task.tournamentId !== ref.tournamentId || task.id !== ref.taskId)) throw uncertain;
      if (data.surveyUrl !== undefined && data.surveyUrl !== '' && !isSurveyUrl(data.surveyUrl)) throw uncertain;
      if (op === 'survey') {
        const input = parameters[2] as {version:string; url:string};
        if (data.surveyUrl !== input.url || typeof data.changed !== 'boolean' ||
            (data.changed && task.version === input.version)) throw uncertain;
      } else if (op === 'detail') {
        if ((parameters[2] as {linkOnly?:boolean})?.linkOnly && typeof data.surveyUrl === 'string') return value;
        if (detail !== null && (typeof detail?.date !== 'string' || !Array.isArray(detail.members) ||
            !detail.members.every((m:Record<string,unknown>) =>
              ['name','id','status','respondent','comment'].every(k => typeof m?.[k] === 'string') &&
              ['○','△','×','未回答'].includes(String(m.status))))) throw uncertain;
        // v3 returned just the detail. Newer deployments include the matching import summary.
        if (summary === undefined) return value;
        if (detail === null && summary === null) return value;
        if (!detail || !summary?.lastImportedAt || detail.members.length !== summary.targetCount ||
            !matchesAnswers(detail.members,summary.answers)) throw uncertain;
      }
      if (op !== 'survey' && !(op === 'get' && summary === null)) {
        if (!validateContract('participationSummary', summary).valid || summary.tournamentId !== ref.tournamentId ||
            summary.taskId !== ref.taskId || (task && summary.version !== task.version)) throw uncertain;
        if (op !== 'preview' && !matchesParticipationTask(task,summary)) throw uncertain;
        if (op === 'confirm' && (typeof data.changed !== 'boolean' ||
            (data.changed && task.version === (parameters[2] as {version:string}).version))) throw uncertain;
      }
      return value;
    }
    const schema = method === 'dashboardRead' ? 'dashboardResponse' : 'patchResponse';
    if (value.status !== 200 || !validateContract(schema, value.body).valid) throw uncertain;
    if (method === 'dashboardPatch') {
      const [ref, input] = parameters as [TaskRef, PatchRequest];
      const {task,changed} = value.body.data as PatchData;
      if (task.id !== ref.taskId || task.tournamentId !== ref.tournamentId ||
          (changed && task.version === input.version) ||
          Object.entries(input.changes).some(([key, value]) => task[key as keyof typeof task] !== (typeof value === 'string' ? value.trim() : value))) {
        throw new Error('保存結果が入力と一致しません。最新情報を確認してください。');
      }
    }
    return value;
  } finally {clearTimeout(timer);}
}

export const api: DashboardApi = {
  loadDashboard: () => call<DashboardData>('dashboardRead', []),
  updateTask: (ref,request) => call<PatchData>('dashboardPatch', [ref,request]),
};

export const participation: ParticipationService = {
  survey: (ref, input) => call('dashboardParticipation', ['survey', ref, input]),
  get: ref => call('dashboardParticipation', ['get', ref]),
  surveyLink: ref => call('dashboardParticipation', ['detail',ref,{linkOnly:true}]),
  detail: ref => call('dashboardParticipation', ['detail',ref]),
  preview: (ref, input) => call('dashboardParticipation', ['preview', ref, input]),
  confirm: (ref, input) => call('dashboardParticipation', ['confirm', ref, input]),
};
