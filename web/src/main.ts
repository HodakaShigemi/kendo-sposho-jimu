import {openParticipation} from './participation';
import './style.css';
import {choicesFor} from './edit-choices';
import {analyzeTournament, isPending, validateContract, type Task, type Tournament, type EditableField, type TaskState} from '../../shared/index.mjs';
import {api, demo, connection} from './api';
import {registerPwa, watchConnectedVersion} from './pwa';

function element<T extends HTMLElement = HTMLElement>(selector: string, parent: ParentNode = document): T {
  const found = parent.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}
const root = element('#kendo-compact-overview');
const content = element('[data-content]');
const live = element('[data-live]');
const soundButton = element<HTMLButtonElement>('[data-action="sound"]');
const scenarioSelect = document.querySelector<HTMLSelectElement>('[data-demo-scenario]');
const entities: Record<string, string> = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
const esc = (value: string) => value.replace(/[&<>"']/g, char => entities[char]);
const statuses: TaskState[] = ['未着手', '対応中', '返答待ち', '完了', '対象外'];
const labels: Record<EditableField, string> = {priority: '要注意', state: '状態', summary: '今の状況', next: '次にすること', owner: '担当', waiting: '返答を待っている相手', due: '期限'};
const dateLabel = (value: string) => value ? value.replaceAll('-', '/') : '日程未定';
const formatUpdated = new Intl.DateTimeFormat('ja-JP', {timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const updatedLabel = (value: string) => value ? formatUpdated.format(new Date(value)) : '未更新';
let tournaments: Tournament[] = [];
let selected: string | null = null;
let viewer = true;
let priorityFirst = false;
let saving = false;
let loading = false;
// Ignore pending UI work after leaving the connected page, even on a later login.
let session = 0;
let editor: {base: Task; latest?: Task} | null = null;
let audioContext: AudioContext | undefined;
let soundEnabled = false;

function taskHTML(task: Task, tournament: Tournament, phase: ReturnType<typeof analyzeTournament>['tasks'][number]) {
  const {kind, label} = phase;
  const dependencies = (ids: string[]) => ids.map(id => tournament.tasks.find(item => item.id === id)!.name).join('・');
  // A task can be waiting on prerequisites and a reply at the same time.
  const waiting = [kind === 'blocked' ? dependencies(phase.blockerIds) + 'の完了' : '', isPending(task) ? task.waiting : ''].filter(Boolean).join('／');
  const badge = kind === 'blocked' || kind === 'reply' ? 'kd-flag' : `kd-status ${kind === 'ready' ? 'kd-status-ready' : ''}`;
  const due = task.due ? `${Number(task.due.slice(5, 7))}/${Number(task.due.slice(8, 10))}` : '未設定';
  return `<details class="kd-task kd-cardtask ${task.priority ? 'kd-priority' : ''} ${kind === 'done' ? 'kd-completed' : ''}" data-task="${esc(task.id)}" data-tournament="${esc(tournament.id)}">
    <summary>
      <div class="kd-taskheading"><span class="kd-taskname"><span class="kd-disclosure" aria-hidden="true">›</span>${task.priority ? '<span aria-label="要注意" role="img">★</span>' : ''}${esc(task.name)}</span><span class="${badge}">${esc(label)}</span>${isPending(task) ? `<span class="kd-due">期限 ${esc(due)}</span>` : ''}</div>
      <p class="kd-summary">${esc(task.summary)}</p>
      ${waiting ? `<p class="kd-waitline">待ち：${esc(waiting)}</p>` : ''}
      ${isPending(task) && task.next ? `<p class="kd-nextline">${kind === 'blocked' ? '解消後' : '次'}：${esc(task.next)}</p>` : ''}
    </summary>
    <div class="kd-details"><dl>
      <dt>担当</dt><dd>${esc(task.owner)}</dd><dt>状態</dt><dd>${esc(task.state)}${label !== task.state ? `（${esc(label)}）` : ''}</dd>
      <dt>前提業務</dt><dd>${esc(dependencies(task.dependsOn) || 'なし')}</dd><dt>更新</dt><dd>${esc(updatedLabel(task.updated))}</dd>
    </dl>
    ${!viewer && task.source === 'participation' ? '<button type="button" data-action="participation">調整さん</button>' : ''}
    ${!viewer && task.editableFields.length ? '<button type="button" data-action="edit">概要を更新</button>' : ''}
    <div data-editor></div></div>
  </details>`;
}
function countsHTML(counts: ReturnType<typeof analyzeTournament>['counts']) {
  return `<div class="kd-overview-count"><span>着手・対応可 <strong>${counts.ready}</strong></span><span>返答待ち <strong>${counts.reply}</strong></span><span>前提待ち <strong>${counts.blocked}</strong></span></div>`;
}
function tournamentHTML(tournament: Tournament, detail = false) {
  const analysis = analyzeTournament(tournament);
  const rows = tournament.tasks.map((task, i) => ({task, phase: analysis.tasks[i]}));
  if (priorityFirst) rows.sort((a,b) => Number(!!b.task.priority) - Number(!!a.task.priority));
  return `<article class="kd-tournament" aria-label="${esc(tournament.name)}の準備全体"><header class="kd-tournament-header">
    <div class="kd-row"><h3>${detail ? esc(tournament.name) : `<button type="button" class="kd-textbutton" data-action="open" data-tournament="${esc(tournament.id)}" aria-label="${esc(tournament.name)}の大会詳細">${esc(tournament.name)} ›</button>`}</h3><span class="kd-date">${esc(dateLabel(tournament.date))}</span></div>
    ${detail ? `<p class="kd-meta">${esc(tournament.place || '場所未定')} · 未完了 ${tournament.tasks.filter(isPending).length}業務</p>` : ''}
    ${countsHTML(analysis.counts)}</header>${rows.map(({task, phase}) => taskHTML(task, tournament, phase)).join('')}</article>`;
}
function render() {
  if (editor) throw new Error('Refusing to replace active input');
  const openRows = Array.from(content.querySelectorAll<HTMLDetailsElement>('details[open]'), row => JSON.stringify([row.dataset.tournament, row.dataset.task]));
  const visible = tournaments.filter(t => !selected || t.id === selected);
  const count = visible.reduce((sum, t) => sum + t.tasks.filter(task => task.priority).length, 0);
  if (priorityFirst) visible.sort((a,b) => Number(b.tasks.some(t => t.priority)) - Number(a.tasks.some(t => t.priority)));
  const sort = count || priorityFirst ? `<button data-action="priority" aria-pressed="${priorityFirst}">★ 要注意 ${count}件 · ${priorityFirst ? '元の順に戻す' : '先に表示'}</button>` : '';
  content.innerHTML = tournaments.length ? `<section class="kd-section" aria-label="${selected ? '大会の詳細' : '大会準備の一覧'}">${selected ? '<button type="button" class="kd-textbutton" data-action="back">← 大会一覧へ</button>' : ''}${sort}${visible.map(t => tournamentHTML(t, Boolean(selected))).join('')}</section>` : '<p>登録されている大会はありません。</p>';
  for (const row of content.querySelectorAll<HTMLDetailsElement>('details')) row.open = openRows.includes(JSON.stringify([row.dataset.tournament, row.dataset.task]));
}
function announce(message: string) {live.textContent = message;}
function busy(value: boolean) {
  saving = value;
  for (const control of root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button, .kd-demo select')) control.disabled = value;
  const fieldset = content.querySelector<HTMLFieldSetElement>('fieldset');
  if (fieldset) fieldset.disabled = value;
  content.setAttribute('aria-busy', String(value));
}
function errorMessage(error: unknown) {return error instanceof Error ? error.message : '処理できませんでした。入力は保持しています。';}
function displayError(message: string) {
  const error = element('[data-error]'); error.textContent = message; error.hidden = false; announce('');
}
function fieldsHTML(task: Task) {
  return task.editableFields.map(field => {
    if (field === 'priority') return `<label class="kd-check"><input type="checkbox" name="priority" ${task.priority ? 'checked' : ''}>★ 要注意にする</label>`;
    let control: string;
    if (field === 'state') control = `<select name="state">${statuses.map(state => `<option${state === task.state ? ' selected' : ''}>${state}</option>`).join('')}</select>`;
    else if (field === 'summary' || field === 'next') control = `<textarea name="${field}" maxlength="500"${field === 'summary' ? ' required' : ''}>${esc(task[field])}</textarea>`;
    else control = `<input name="${field}" ${field === 'due' ? 'type="date"' : `maxlength="100"${field === 'owner' ? ' required' : ''}`} value="${esc(task[field])}">`;
    const choices = field === 'summary' || field === 'next' || field === 'owner' ? choicesFor(task.tournamentId)?.[field] : undefined;
    const buttons = choices?.map(value => `<button type="button" data-action="choice" data-field="${field}">${esc(value)}</button>`).join('');
    return `<div><label>${labels[field]}${control}</label>${buttons ? `<div class="kd-choices">${buttons}</div>` : ''}</div>`;
  }).join('');
}
function focusEditor(form: HTMLElement) {
  form.focus({preventScroll:true});
  form.scrollIntoView({block:'start'});
}
function openEditor(button: HTMLElement) {
  if (editor) {const form = element<HTMLFormElement>('form'); element<HTMLDetailsElement>('details:has(form)').open = true; focusEditor(form); return;}
  const row = button.closest<HTMLDetailsElement>('details')!;
  const task = tournaments.find(t => t.id === row.dataset.tournament)!.tasks.find(t => t.id === row.dataset.task)!;
  if (viewer || !task.editableFields.length) return;
  editor = {base: structuredClone(task)};
  announce('');
  button.hidden = true;
  element('[data-editor]', row).innerHTML = `<form class="kd-editor" tabindex="-1" aria-label="${esc(task.name)}の概要更新"><fieldset>${fieldsHTML(task)}</fieldset>
    <p class="kd-error" data-error role="alert" hidden></p><div class="kd-latest" data-latest hidden></div>
    <div class="kd-editor-actions"><button type="submit" class="kd-primary">保存</button><button type="button" data-action="cancel">キャンセル</button><button type="button" data-action="latest" hidden>最新情報を確認</button><button type="button" data-action="rebase" hidden>最新情報に入力を再適用</button></div></form>`;
  focusEditor(element('form'));
}
function changesFromForm() {
  const base = editor!.base;
  const values = new FormData(element<HTMLFormElement>('form'));
  return Object.fromEntries(base.editableFields.flatMap<[EditableField, string | boolean]>(field => {
    if (field === 'priority') return values.has(field) === !!base.priority ? [] : [[field, values.has(field)]];
    const value = String(values.get(field) ?? '').trim();
    return value === base[field] ? [] : [[field, value]];
  })) as Partial<Pick<Task, EditableField>>;
}
function closeEditor() {
  const {tournamentId, id} = editor!.base;
  editor = null;
  render();
  const row = Array.from(content.querySelectorAll<HTMLDetailsElement>('details')).find(row => row.dataset.tournament === tournamentId && row.dataset.task === id);
  if (!row) return;
  row.open = true;
  const summary = element('summary', row);
  summary.focus({preventScroll:true});
  summary.scrollIntoView({block:'start'});
}
function canLeave() {return !editor || window.confirm('編集中の入力を破棄しますか？');}
async function load() {
  if (loading || saving || editor) return;
  loading = true; content.textContent = '読み込み中…';
  const started = session;
  try {
    const result = await api.loadDashboard();
    if (started !== session) return;
    if (!result.body.ok) throw new Error(result.body.error.message);
    if (!validateContract('dashboardResponse', result.body).valid) throw new Error('受信した情報を確認できませんでした。');
    tournaments = result.body.data.tournaments; viewer = result.body.data.user.role === 'viewer';
    element('[data-role]').textContent = result.body.data.user.displayName;
    soundButton.hidden = viewer;
    render();
  } catch (error) {
    if (started !== session) return;
    content.innerHTML = `<p role="alert">${esc(errorMessage(error))}</p><button type="button" data-action="retry">再読み込み</button>`;
  } finally {if (started === session) loading = false;}
}
async function latest() {
  if (!editor) return;
  busy(true);
  const started = session;
  try {
    const result = await api.loadDashboard();
    if (started !== session) return;
    if (!result.body.ok) throw new Error(result.body.error.message);
    if (!validateContract('dashboardResponse', result.body).valid) throw new Error('受信した情報を確認できませんでした。');
    const task = result.body.data.tournaments.find(t => t.id === editor!.base.tournamentId)?.tasks.find(t => t.id === editor!.base.id);
    if (!task) throw new Error('対象の業務が見つかりません。');
    editor.latest = task;
    const panel = element('[data-latest]');
    panel.textContent = '取得した最新情報（入力は保持中）\n' + task.editableFields.map(field => `${labels[field]}：${field === 'priority' ? (task.priority ? 'あり' : 'なし') : task[field] || '未設定'}`).join('\n');
    panel.hidden = false;
    element('[data-action="rebase"]').hidden = false;
  } catch (error) {if (started === session) displayError(errorMessage(error));}
  finally {if (started === session) busy(false);}
}
function rebase() {
  if (!editor?.latest) return;
  const changes = changesFromForm();
  const next = {...editor.latest, ...changes};
  editor.base = editor.latest;
  editor.latest = undefined;
  element('fieldset').innerHTML = fieldsHTML(next);
  element('[data-latest]').hidden = true;
  element('[data-error]').hidden = true;
  element('[data-action="rebase"]').hidden = true;
  announce('最新情報に、変更した項目だけを再適用しました。内容を確認して保存してください。');
}
async function save() {
  if (!editor || saving || viewer) return;
  const base = editor.base;
  const changes = changesFromForm();
  if (!Object.keys(changes).length) {closeEditor(); announce('変更はありません。'); return;}
  const request = {version: base.version, changes};
  if (!validateContract('patchRequest', request).valid) {displayError('入力内容を確認してください。概要・担当は必須です。'); return;}
  busy(true); element('[data-error]').hidden = true; announce('保存中…');
  const started = session;
  try {
    const ref = {tournamentId: base.tournamentId, taskId: base.id};
    if (!navigator.onLine) throw new Error('通信できません。入力は保持しています。');
    if (demo && scenarioSelect) {
      await demo.prepareSave(scenarioSelect.value, ref, request);
      scenarioSelect.value = 'normal';
    }
    const result = await api.updateTask(ref, request);
    if (started !== session) return;
    if (!result.body.ok) throw new Error(`${result.status === 409 ? '更新が競合しました。' : ''}${result.body.error.message}`);
    if (!validateContract('patchResponse', result.body).valid) throw new Error('保存結果を確認できませんでした。最新情報を確認してください。');
    const saved = result.body.data;
    const tournament = tournaments.find(t => t.id === base.tournamentId)!;
    tournament.tasks[tournament.tasks.findIndex(t => t.id === base.id)] = saved.task;
    closeEditor();
    announce(saved.changed && saved.stateChanged ? '状態を更新しました。対応ありがとうございます。' : saved.changed ? (demo ? '概要を保存しました（モック）。' : '概要を保存しました。') : '変更はありません。');
    if (saved.changed && saved.stateChanged) giveFeedback();
  } catch (error) {
    if (started !== session) return;
    displayError(errorMessage(error));
    element('[data-action="latest"]').hidden = false;
  } finally {if (started === session) busy(false);}
}
function toggleSound() {
  try {
    if (!soundEnabled) {audioContext ??= new AudioContext(); void audioContext.resume().catch(() => {});}
    soundEnabled = !soundEnabled; soundButton.setAttribute('aria-pressed', String(soundEnabled)); soundButton.textContent = soundEnabled ? '効果音 オン' : '効果音 オフ';
  } catch {announce('このブラウザでは効果音を使えません。');}
}
function giveFeedback() {
  try {navigator.vibrate?.(25);} catch { /* Visual confirmation remains available. */ }
  if (!soundEnabled || audioContext?.state !== 'running') return;
  try {
    const oscillator = audioContext.createOscillator(), gain = audioContext.createGain(), now = audioContext.currentTime;
    oscillator.frequency.setValueAtTime(523.25, now); oscillator.frequency.setValueAtTime(659.25, now + .08);
    gain.gain.setValueAtTime(.04, now); gain.gain.exponentialRampToValueAtTime(.001, now + .2);
    oscillator.connect(gain).connect(audioContext.destination); oscillator.start(now); oscillator.stop(now + .2);
  } catch { /* Visual confirmation remains available. */ }
}
function endSession() {
  if (!connection) return;
  session++;
  connection.clear();
  loading = false;
  tournaments = [];
  editor = null;
  selected = null;
  priorityFirst = false;
  viewer = true;
  soundEnabled = false;
  soundButton.hidden = true;
  soundButton.textContent = '効果音 オフ';
  soundButton.setAttribute('aria-pressed', 'false');
  root.querySelector('dialog')?.remove();
  busy(false);
  content.textContent = '検証用のアカウントで接続してください。';
  element('[data-role]').textContent = '';
  element('[data-consent]').hidden = false;
  element('[data-action="login"]').textContent = 'Google で接続';
  element('[data-action="logout"]').hidden = true;
  announce('接続を終了しました。');
}
root.addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!button || saving || loading) return;
  switch (button.dataset.action) {
    case 'login': void login(); break;
    case 'logout':
      if (connection && canLeave()) {
        endSession();
        element('[data-action="login"]').focus();
      }
      break;
    case 'sound': toggleSound(); break;
    case 'retry': void load(); break;
    case 'participation': {
      if (editor) {announce('概要の編集を終えてから開いてください。'); break;}
      const row = button.closest('details')!;
      const tournament = tournaments.find(t => t.id === row.dataset.tournament)!;
      const task = tournament.tasks.find(t => t.id === row.dataset.task)!;
      announce('');
      const started = session;
      openParticipation(tournament,task,saved=>{
        if (started !== session) return;
        Object.assign(task,saved);
        render();
      });
      break;
    }
    case 'choice': {
      const input = element<HTMLFormElement>('form').elements.namedItem(button.dataset.field!) as HTMLInputElement | HTMLTextAreaElement;
      input.value = button.textContent!;
      break;
    }
    case 'priority':
      if (editor) {focusEditor(element('form')); announce('概要の編集を終えてから並べ替えてください。'); break;}
      priorityFirst = !priorityFirst;
      render();
      element('[data-action="priority"]').focus();
      break;
    case 'edit': openEditor(button); break;
    case 'cancel': closeEditor(); announce('入力をキャンセルしました。'); break;
    case 'latest': void latest(); break;
    case 'rebase': rebase(); break;
    case 'open': case 'back':
      if (!canLeave()) return;
      editor = null; selected = button.dataset.tournament ?? null; announce(''); render(); content.querySelector<HTMLElement>('button,summary')?.focus(); break;
    case 'load-failure':
      if (!canLeave()) return;
      editor = null; demo?.failLoad(); void load(); break;
  }
});
root.addEventListener('submit', event => {event.preventDefault(); void save();});
function updateNetwork() {element('[data-network]').hidden = navigator.onLine;}
window.addEventListener('online', updateNetwork);
window.addEventListener('offline', updateNetwork);
window.addEventListener('beforeunload', event => {if (editor || saving || root.querySelector('dialog[open][data-link-dirty=true]')) {event.preventDefault(); event.returnValue = '';}});
updateNetwork();
async function login() {
  if (!connection || saving || loading) return;
  busy(true);
  announce('Google の認証を待っています。');
  const started = session;
  try {
    await connection.login();
    if (started !== session) return;
    element('[data-consent]').hidden = true;
    element('[data-action="login"]').textContent = 'Google に再接続';
    element('[data-action="logout"]').hidden = false;
  } catch (error) {
    if (started !== session) return;
    announce(errorMessage(error));
    return;
  } finally {if (started === session) busy(false);}
  announce('');
  if (editor) await latest();
  else {selected = null; await load();}
}

if (connection) {
  watchConnectedVersion(element('[data-update]'),element('[data-check-update]'),element('[data-version-status]'));
  window.addEventListener('pagehide', endSession);
  window.addEventListener('pageshow', event => {if (event.persisted) window.location.reload();});
} else if (scenarioSelect) {
  void registerPwa(element('[data-update]'));
  void load();
}
