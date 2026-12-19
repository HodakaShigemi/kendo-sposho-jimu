import {readFile, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {getEditableFields, assertContract} from '../shared/index.mjs';

// Input is a private JSON array of tournaments, including their nested tasks.
// Never guess which legacy tasks should be managed by participation imports.
export function prepareDashboard(input) {
  if (!Array.isArray(input) || !input.length) throw Error('大会が必要です。');
  const tournaments = input.map(t => ({...t, tasks:t.tasks.map(task => {
    const source = Object.hasOwn(task, 'source') ? task.source : 'manual';
    return {...task, source, editableFields:getEditableFields(source,'editor'), version:randomUUID()};
  })}));
  const user = {uid:'office',displayName:'事務局',role:'editor'};
  assertContract('dashboardResponse',{ok:true,data:{user,tournaments}});
  const rows = tournaments.map(t => JSON.stringify(t));
  if (rows.some(row => row.length > 49000)) throw Error('大会のサイズが上限を超えています。');
  return ['DASHBOARD-V1', ...rows].join('\n') + '\n';
}

if (process.argv[1] === import.meta.filename) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw Error('入力 JSON と新規出力 TSV を指定してください。');
  try {
    const rows = prepareDashboard(JSON.parse(await readFile(input,'utf8')));
    await writeFile(output, rows, {flag:'wx',mode:0o600});
    console.log('大会数', rows.split('\n').length - 2);
  } catch (error) {
    console.error('作成できません。入力形式・容量・出力先の重複を確認してください。');
    for (const issue of error.issues ?? []) console.error(issue.path, issue.keyword);
    process.exitCode = 1;
  }
}
