import {mapResponses, readCSV, results, suggestions, type ApiResult, type ParticipationInput,
  type ParticipationDetail, type Task} from '../../shared/index.mjs';
import {connection, participation} from './api';

function unwrap<T>({body, status}:ApiResult<T>) {
  if (!body.ok) throw Error(status === 409 ? '更新が競合しました。最新の結果を読み込み、再確認してください。' : body.error.message);
  return body.data;
}
function showMembers(box:HTMLElement, detail:ParticipationDetail) {
  box.replaceChildren();
  const heading = document.createElement('strong');
  heading.textContent = detail.date + ' · ' + detail.members.length + '人';
  box.append(heading);
  for (const m of detail.members) {
    const line = document.createElement('p');
    line.textContent = m.status + '　' + m.name + (m.respondent ? '（' + m.respondent + '）' : '') +
      (m.comment ? '\n' + m.comment : '');
    box.append(line);
  }
}

export function openParticipation(title:string, task:Task, update:(saved:Task, changed:boolean)=>void) {
  const ref = {tournamentId:task.tournamentId, taskId:task.id};
  const dialog = document.createElement('dialog');
  dialog.className = 'kd-import kd-editor';
  dialog.setAttribute('aria-label','参加確認');
  dialog.innerHTML = `
    <header class="kd-row"><strong></strong><button id="dismiss">閉じる</button></header>
    <fieldset>
      <section><h3>確定済みの回答</h3><div id="saved"></div></section>
      <div class="kd-editor-actions"><button id="refresh">最新の結果を読み込む</button>
        ${connection ? '<button id="connect">Google に再接続</button>' : ''}</div>
      <h3>調整さんから取り込む</h3>
      <p>検証用の仮名データだけを使ってください。${connection ? '確認時に CSV と名簿を検証用サーバーへ送信します。' : 'この画面を再読み込みするとデータは消えます。'}</p>
      <label>対象者名簿（1行に1人）<textarea autocomplete="off" rows="3" placeholder="仮名A&#10;仮名B"></textarea></label>
      <label>調整さんの CSV<input type="file" accept=".csv,text/csv"></label>
      <section id="match" hidden>
        <label>対象日程<select id="date"></select></label>
        <p id="counts"></p><p>兄弟は同じ回答欄を選べます。使わない回答欄は対象外にしてください。</p>
        <div id="assign"></div><div id="ignore"></div>
        <button id="preview">取り込み内容を確認</button>
      </section>
      <section id="review" hidden>
        <h3>取り込み前の確認（未保存）</h3><strong id="totals"></strong>
        <div id="draft"></div><p>確定すると前回の回答を置き換えます。</p>
        <button id="confirm" class="kd-primary">この内容で確定</button>
      </section>
    </fieldset>
    <p role="alert" class="kd-error"></p><p role="status"></p>`;
  document.querySelector('#kendo-compact-overview')!.append(dialog);
  const el = <T extends HTMLElement = HTMLElement>(s:string) => dialog.querySelector<T>(s)!;
  el('header strong').textContent = title + ' · 参加確認';
  const rosterBox = el<HTMLTextAreaElement>('textarea');
  const file = el<HTMLInputElement>('input');
  const date = el<HTMLSelectElement>('#date');
  const fieldset = el<HTMLFieldSetElement>('fieldset');
  const message = el('[role=alert]');
  let csv = '';
  let data:ReturnType<typeof readCSV>;
  let version = '';
  let pending:(ParticipationInput & {version:string}) | undefined;
  const roster = () => rosterBox.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
    .map((name,i)=>({id:String(i+1),name}));
  function invalidate() {
    pending = undefined;
    el('#review').hidden = true;
    el('#draft').replaceChildren();
    message.textContent = '';
  }
  function assign() {
    if (!csv) return;
    if (roster().length > 300) {
      el('#assign').replaceChildren();
      el('#ignore').replaceChildren();
      el('#counts').textContent = '対象者は300人以内にしてください。';
      return;
    }
    const members = roster();
    el('#counts').textContent = data.names.length + '回答欄 · 対象 ' + members.length + '人';
    const ids = suggestions(data.names,members);
    el('#assign').replaceChildren();
    el('#ignore').replaceChildren();
    const names = data.names.map((name,i)=> (i+1) + '. ' + (name || '無記名') + ' ' + (data.dates[date.selectedIndex-1]?.[i+1] || ''));
    for (const member of members) {
      const label = document.createElement('label');
      label.textContent = member.id + '. ' + member.name;
      const select = document.createElement('select');
      select.add(new Option('該当なし（未回答）'));
      names.forEach(name=>select.add(new Option(name)));
      select.selectedIndex = ids.findIndex(group=>group.includes(member.id)) + 1;
      label.append(select);
      el('#assign').append(label);
    }
    for (const name of names) {
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      label.append(check, name + ' を対象外にする');
      el('#ignore').append(label);
    }
  }
  async function run(action:()=>Promise<void>) {
    fieldset.disabled = true;
    el<HTMLButtonElement>('#dismiss').disabled = true;
    message.textContent = '';
    el('[role=status]').textContent = '処理中…';
    try {await action();}
    catch (error) {
      message.textContent = error instanceof Error ? error.message : '処理できませんでした。';
      message.scrollIntoView({block:'nearest'});
    } finally {
      fieldset.disabled = false;
      el<HTMLButtonElement>('#dismiss').disabled = false;
      el('[role=status]').textContent = '';
    }
  }
  async function refresh() {
    invalidate();
    el('#saved').replaceChildren();
    const first = !version;
    version = '';
    const saved = unwrap(await participation.detail(ref));
    version = saved.task.version;
    update(saved.task,false);
    if (saved.detail) {
      showMembers(el('#saved'),saved.detail);
      if (first && !rosterBox.value && !csv) rosterBox.value = saved.detail.members.map(m=>m.name).join('\n');
    } else el('#saved').textContent = 'まだ確定していません。';
  }
  dialog.oncancel = event => {if (fieldset.disabled) event.preventDefault();};
  dialog.onclose = () => dialog.remove();
  el('#dismiss').onclick = () => dialog.close();
  el('#refresh').onclick = () => run(refresh);
  if (connection) el('#connect').onclick = () => run(async()=>{await connection!.login(); await refresh();});
  fieldset.oninput = invalidate;
  rosterBox.oninput = assign;
  date.onchange = () => {
    const selected = Array.from(el('#assign').querySelectorAll('select'), s=>s.selectedIndex);
    const ignored = Array.from(el('#ignore').querySelectorAll('input'), c=>c.checked);
    assign();
    el('#assign').querySelectorAll('select').forEach((s,i)=>s.selectedIndex = selected[i]);
    el('#ignore').querySelectorAll('input').forEach((c,i)=>c.checked = ignored[i]);
  };
  file.onchange = () => run(async()=>{
    invalidate();
    csv = '';
    el('#match').hidden = true;
    const source = file.files?.[0];
    if (!source) return;
    if (source.size > 750000) throw Error('CSV が大きすぎます。');
    const bytes = await source.arrayBuffer();
    let text:string;
    try {text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch {text = new TextDecoder('shift_jis',{fatal:true}).decode(bytes);}
    data = readCSV(text);
    if (text.length > 250000 || data.names.length > 300) throw Error('CSV が大きすぎます。');
    csv = text;
    date.replaceChildren(new Option('日程を選択してください'), ...data.dates.map(row=>new Option(row[0])));
    el('#match').hidden = false;
    assign();
  });
  el('#preview').onclick = () => run(async()=>{
    invalidate();
    if (!version) throw Error('最新の結果を読み込んでください。');
    if (!date.selectedIndex) throw Error('対象日程を選択してください。');
    const members = roster();
    if (members.length > 300) throw Error('対象者は300人以内にしてください。');
    const mapping:ParticipationInput['mapping'] = Array.from(el('#ignore').querySelectorAll('input'), c=>({ids:[], ignore:c.checked}));
    el('#assign').querySelectorAll('select').forEach((select,i)=>{
      if (select.selectedIndex) mapping[select.selectedIndex-1].ids.push(members[i].id);
    });
    const dateIndex = date.selectedIndex-1;
    const rows = results(mapResponses(data,dateIndex,members,mapping));
    const input = {csv,dateIndex,roster:members,mapping};
    const {summary} = unwrap(await participation.preview(ref,input));
    if (summary.version !== version) throw Error('更新がありました。最新の結果を読み込んでください。');
    if (!summary.answers) throw Error('対象者と回答欄を確認してください。');
    const {yes,maybe,no,unanswered} = summary.answers;
    el('#totals').textContent = '○ '+yes+'人・△ '+maybe+'人・× '+no+'人・未回答 '+unanswered+'人';
    showMembers(el('#draft'),{date:data.dates[dateIndex][0],members:rows});
    pending = {...input,version};
    el('#review').hidden = false;
    el('#review').scrollIntoView({block:'nearest'});
  });
  el('#confirm').onclick = () => run(async()=>{
    if (!pending) return;
    const saved = unwrap(await participation.confirm(ref,pending));
    dialog.close();
    update(saved.task,saved.changed);
  });
  dialog.showModal();
  void run(refresh);
}
