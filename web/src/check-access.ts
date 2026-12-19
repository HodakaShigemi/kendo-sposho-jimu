// Local verification with synthetic data. Never display response bodies or login errors.
import {requestToken} from './google-token';
import {validateContract} from '../../shared/index.mjs';
import expected from '../../contracts/fixtures/access-sample.json';
import sample from '../../contracts/fixtures/dashboard.valid.json';
import {api, connection, participation} from './google-api';

const exact = document.querySelector('input')!;
const button = document.querySelector('button')!;
const denial = document.querySelector<HTMLButtonElement>('#check-denial')!;
const status = document.querySelector<HTMLElement>('[role=status]')!;
const report = document.querySelector<HTMLElement>('[data-report]')!;
const ref = {tournamentId:'newyear', taskId:'attendance'};

async function compare() {
  // Request detail first so rejection of the dashboard cannot mask a detail access failure.
  const full = (await participation.detail(ref)).body;
  if (!full.ok) return full.error.code === 'FORBIDDEN' ? '詳細 API がアクセスを拒否しました。' : '詳細の取得を確認できません。';
  const link = (await participation.surveyLink(ref)).body;
  const list = (await api.loadDashboard()).body;
  if (!link.ok || !list.ok) return 'リンクまたは一覧を確認できません。';
  const {task, detail, summary, surveyUrl} = full.data;
  const listed = list.data.tournaments.find(t=>t.id === ref.tournamentId)?.tasks.find(t=>t.id === ref.taskId);
  if (listed?.version !== task.version || link.data.task.version !== task.version)
    return '業務の版が異なります。再度確認してください。';
  if (Object.keys(link.data).some(key=>!['task','surveyUrl'].includes(key)) ||
      typeof surveyUrl !== 'string' || link.data.surveyUrl !== surveyUrl)
    return 'リンク専用の応答に余分な項目または不一致があります。';
  if (!detail || !summary) return '仮名の出欠データが不足しています。';
  const members = detail.members;
  // Compare values only. A comment can also be a substring of an unchanged fixture summary.
  const originalSummaries = new Set<unknown>();
  for (const tournament of list.data.tournaments) {
    const initial = sample.data.tournaments.find(t=>t.id === tournament.id);
    for (const item of tournament.tasks) {
      if (initial?.tasks.find(t=>t.id === item.id)?.summary === item.summary) originalSummaries.add(item);
    }
  }
  const matches = new Set<string>();
  const fields = new Set(['name','place','summary','next','waiting','owner','due','state','date','updated']);
  function inspect(value:unknown, area:string, field = '', parent?:unknown) {
    if (value && typeof value === 'object') {
      for (const [key,child] of Object.entries(value)) inspect(child, area, key, value);
      return;
    }
    if (typeof value !== 'string' || !value) return;
    const location = area + '・' + (fields.has(field) ? field : '識別子など');
    if ((surveyUrl && value.includes(surveyUrl)) || /chouseisan\.com\//i.test(value))
      matches.add(location + 'に URL');
    for (const m of members) {
      for (const [kind,text] of [['氏名',m.name],['回答者',m.respondent],['コメント',m.comment]]) {
        if (!text.trim() || !value.includes(text)) continue;
        const baseline = field === 'summary' && originalSummaries.has(parent);
        matches.add(location + 'に' + kind + (value === text ? 'が完全一致' : 'が部分一致') +
          (baseline ? '（初期サンプルと同じ概要）' : ''));
      }
    }
  }
  inspect(list.data,'一覧');
  inspect(link.data.task,'リンク用業務');
  const coverage = members.some(m=>m.status === '未回答' && m.name.trim()) &&
    members.some(m=>m.status !== '未回答' && m.name.trim() && m.comment.trim())
    ? '詳細の出欠・未回答者名・コメントを取得しました。'
    : '未回答者名とコメント付き回答の両方がある仮名データが必要です。';
  const overlap = matches.size ? '混入の有無を確認してください。' + [...matches].join('、') + '。'
    : '一覧とリンク用の業務に同じ文字列はありません。';
  let comparison = '';
  if (exact.checked) {
    const equal = detail.date === expected.date && members.length === expected.members.length &&
      expected.members.every(row=>members.some(m=>m.id === row.id && m.name === row.name &&
        m.respondent === row.respondent && m.status === row.status && m.comment === row.comment));
    comparison = equal ? '日程と4人全員の出欠・氏名・回答者・コメント原文が一致しました。'
      : '権限検証用データと一致しません。';
  }
  return comparison + coverage + overlap + (surveyUrl ? '' : 'URL は未登録のため照合対象外です。');
}

// The normal client clears credentials on the first refusal. This local-only check
// uses a single login for three fixed probes and never submits a writable patch.
async function checkDenial() {
  const token = await requestToken(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  const probes = [
    ['出欠詳細','dashboardParticipation',['detail',ref]],
    ['一覧','dashboardRead',[]],
    ['概要更新','dashboardPatch',[{tournamentId:'winter',taskId:'equipment'},{version:'verification-invalid',changes:{}}]],
  ] as const;
  const lines = [];
  for (const [name,method,parameters] of probes) {
    try {
      const res = await fetch('https://script.googleapis.com/v1/scripts/' + import.meta.env.VITE_GAS_DEPLOYMENT_ID + ':run', {
        method:'POST', credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(30000),
        headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
        body:JSON.stringify({function:method,parameters,devMode:false}),
      });
      const op = await res.json();
      const result = op?.response?.result;
      if (res.status === 403 && op?.error?.status === 'PERMISSION_DENIED') {
        lines.push(name + '　Google が拒否（HTTP 403、理由は未特定）');
      } else if (res.status === 200 && op?.done === true && !op.error && result?.status === 403 &&
        validateContract('errorResponse',result.body).valid && result.body.error.code === 'FORBIDDEN') {
        lines.push(name + '　業務 API が拒否（FORBIDDEN）');
      } else {
        lines.push(name + '　権限拒否を確認できません（HTTP ' + res.status + '）');
      }
    } catch {
      lines.push(name + '　通信または応答を確認できません');
    }
  }
  report.textContent = lines.join('\n');
  return '操作ごとの判定を確認してください。';
}

if (import.meta.env.DEV && location.origin === 'http://127.0.0.1:5174' &&
    /^[\w-]+\.apps\.googleusercontent\.com$/.test(import.meta.env.VITE_GOOGLE_CLIENT_ID || '') &&
    /^[\w-]+$/.test(import.meta.env.VITE_GAS_DEPLOYMENT_ID || '')) {
  button.disabled = denial.disabled = false;
  status.textContent = '未接続';
  button.onclick = denial.onclick = async event => {
    button.disabled = denial.disabled = true;
    exact.disabled = true;
    report.textContent = '';
    status.textContent = '確認中…';
    try {
      if (event.currentTarget === denial) {
        status.textContent = await checkDenial();
        return;
      }
      await connection.login();
      status.textContent = await compare();
      report.textContent = document.querySelector('[data-cache]')!.textContent;
    } catch {
      status.textContent = '認証・通信または応答の確認に失敗しました。権限の判定はできません。';
    } finally {
      connection.clear();
      exact.disabled = false;
      button.disabled = denial.disabled = false;
    }
  };
}
