// Synthetic, isolated permission check only. Never read or update an existing sheet.
import {writeFile} from 'node:fs/promises';
import fixture from '../contracts/fixtures/dashboard.valid.json' with {type:'json'};
import sample from '../contracts/fixtures/access-sample.json' with {type:'json'};
import {participationResult, validateImports} from '../shared/participation.mjs';
import {prepareDashboard} from './prepare-dashboard.mjs';
import {randomUUID} from 'node:crypto';

export function prepareAccessSample() {
  const [header, ...rows] = prepareDashboard(fixture.data.tournaments).trimEnd().split('\n');
  const tournaments = rows.map(row=>JSON.parse(row));
  const tournament = tournaments.find(item=>item.id === 'newyear');
  const task = tournament.tasks.find(item=>item.id === 'attendance');
  const answered = sample.members.filter(member=>member.status !== '未回答');
  const csvRow = values=>values.map(value=>'"'+value.replaceAll('"','""')+'"').join(',');
  const input = {
    csv:['仮名の権限検証',csvRow(['日程',...answered.map(m=>m.respondent)]),
      csvRow([sample.date,...answered.map(m=>m.status)]),
      csvRow(['コメント',...answered.map(m=>m.comment)])].join('\n'),
    dateIndex:0, version:task.version,
    roster:sample.members.map(({id,name})=>({id,name})),
    mapping:answered.map(m=>({ids:[m.id]})),
  };
  const plan = participationResult(task, null, 'confirm', input, ()=>new Date().toISOString(), randomUUID);
  if (!plan.save) throw Error('仮名データを確定できません。');
  Object.assign(task,plan.response.body.data.task);
  const imports = [plan.save];
  if (!validateImports(tournament,imports)) throw Error('仮名データが不整合です。');
  const output = tournaments.map(t=>JSON.stringify(t===tournament ? {tournament,imports} : t));
  return [header,...output,''].join('\n');
}

if (process.argv[1] === import.meta.filename) {
  const output = process.argv[2];
  if (!output?.endsWith('.tsv')) throw Error('新規の出力先 .tsv を指定してください。');
  await writeFile(output,prepareAccessSample(),{flag:'wx',mode:0o600});
}
