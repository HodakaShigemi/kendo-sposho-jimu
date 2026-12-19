import {isSurveyUrl, type ApiResult, type Tournament, type Task} from '../../shared/index.mjs';
import {connection, participation} from './api';

function unwrap<T>({body,status}:ApiResult<T>) {
  if (!body.ok) throw Error(status === 409 ? '別の更新がありました。最新の登録内容を読み込んでください。' : body.error.message);
  return body.data;
}

export function openParticipation(tournament:Tournament, task:Task, update:(saved:Task)=>void) {
  const ref = {tournamentId:task.tournamentId, taskId:task.id};
  const dialog = document.createElement('dialog');
  dialog.className = 'kd-survey';
  dialog.setAttribute('aria-label','調整さん');
  dialog.innerHTML = `
    <header class="kd-row"><strong></strong><button id="dismiss">閉じる</button></header>
    <a id="event-page" class="kd-primary" target="_blank" rel="noopener noreferrer" hidden>集計結果を見る ↗</a>
    <a href="https://chouseisan.com/" target="_blank" rel="noopener noreferrer">調整さんの作成画面を開く ↗</a>
    <label>集計用 URL（参加者用）<input type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://chouseisan.com/s?h=…"></label>
    <button id="link" class="kd-primary">URL を登録</button>
    <p role="status"></p><p role="alert" class="kd-error"></p>
    <div class="kd-editor-actions" hidden>
      <button id="refresh">最新の登録内容を読み込む</button>
      ${connection ? '<button id="connect">Google に再接続</button>' : ''}
    </div>`;
  const el = <T extends HTMLElement = HTMLElement>(s:string) => dialog.querySelector<T>(s)!;
  el('strong').textContent = tournament.name + ' · 調整さん';
  const input = el<HTMLInputElement>('input');
  const link = el<HTMLAnchorElement>('#event-page');
  const save = el<HTMLButtonElement>('#link');
  const status = el('[role=status]');
  const error = el('[role=alert]');
  const recovery = el('.kd-editor-actions');
  let version = '', stored = '', busy = false;
  function sync() {
    const dirty = input.value.trim() !== stored;
    dialog.dataset.linkDirty = String(dirty);
    el<HTMLButtonElement>('#dismiss').disabled = busy && !!version;
    input.disabled = busy || !version;
    save.disabled = input.disabled || !dirty;
    save.textContent = !stored ? 'URL を登録' : input.value.trim() ? 'URL を更新' : '登録を解除';
  }
  function display(saved:{task:Task;surveyUrl?:string}, preserve:boolean) {
    if (saved.surveyUrl === undefined) throw Error('この接続先は URL 登録に対応していません。');
    version = saved.task.version;
    stored = saved.surveyUrl;
    if (!preserve) input.value = stored;
    link.hidden = !stored;
    if (stored) link.href = stored;
    else link.removeAttribute('href');
    update(saved.task);
  }
  async function run(action:()=>Promise<void>) {
    busy = true;
    sync();
    recovery.hidden = true;
    error.textContent = '';
    status.textContent = '処理中…';
    try {await action();}
    catch (reason) {
      status.textContent = '';
      error.textContent = reason instanceof Error ? reason.message : '処理できませんでした。';
      recovery.hidden = false;
    } finally {busy = false; sync();}
  }
  function refresh(login = false) {
    const preserve = dialog.dataset.linkDirty === 'true';
    version = '';
    link.hidden = true;
    link.removeAttribute('href');
    void run(async()=>{
      if (login) await connection!.login();
      const saved = unwrap(await participation.surveyLink(ref));
      if (!dialog.isConnected) return;
      display(saved,preserve);
      status.textContent = preserve && input.value.trim() !== stored ? '入力を保持しました。登録内容を確認してから保存してください。' : '';
    });
  }
  input.oninput = () => {status.textContent = error.textContent = ''; sync();};
  save.onclick = () => {
    const url = input.value.trim();
    if (url && !isSurveyUrl(url)) {
      error.textContent = '調整さんの参加者用 URL を確認してください。';
      input.focus();
      return;
    }
    if (!url && !window.confirm('この大会の URL 登録を解除しますか？')) return;
    void run(async()=>{
      const saved = unwrap(await participation.survey(ref,{version,url}));
      if (!dialog.isConnected) return;
      display(saved,false);
      status.textContent = url ? 'URL を保存しました。' : '登録を解除しました。';
    });
  };
  const canClose = () => dialog.dataset.linkDirty !== 'true' || window.confirm('未保存の URL を破棄して閉じますか？');
  el('#dismiss').onclick = () => {if (canClose()) dialog.close();};
  dialog.oncancel = event => {if ((busy && version) || !canClose()) event.preventDefault();};
  dialog.onclose = () => dialog.remove();
  el('#refresh').onclick = () => refresh();
  if (connection) el('#connect').onclick = () => refresh(true);
  document.querySelector('#kendo-compact-overview')!.append(dialog);
  dialog.showModal();
  refresh();
}
