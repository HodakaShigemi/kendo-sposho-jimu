import {readCSV, mapResponses, results} from './chouseisan.mjs';
import {assertContract} from './validation.mjs';
import {assessParticipation} from './domain.mjs';

const categories = new Map([['○', 'yes'], ['△', 'maybe'], ['×', 'no'], ['未回答', 'unanswered']]);

// A preview contains counts only. Recompute from the original inputs on confirmation.
export function prepareParticipation(task, {csv, dateIndex, roster, mapping}) {
  const data = readCSV(csv);
  if (!Number.isInteger(dateIndex) || !data.dates[dateIndex]?.[0].trim()) {
    throw Error('対象日程を選択してください');
  }
  if (!Array.isArray(roster) || !Array.isArray(mapping) || mapping.length > data.names.length) {
    throw Error('名簿または回答欄を確認してください');
  }
  const members = new Set();
  for (const {id, name} of roster) {
    if (typeof id !== 'string' || !id.trim() || members.has(id) || typeof name !== 'string' || !name.trim()) {
      throw Error('対象者の識別子と名前を確認してください');
    }
    members.add(id);
  }
  const assignments = data.names.map((_, index) => {
    const entry = mapping[index] ?? {};
    const {ids = [], ignore = false} = entry;
    if (!Array.isArray(ids) || typeof ignore !== 'boolean' || (ignore && ids.length)) {
      throw Error('回答欄の対応づけを確認してください');
    }
    return {ids, ignore};
  });
  const unresolved = assignments.filter(entry => !entry.ignore && !entry.ids.length).length;
  const summary = {
    tournamentId: task.tournamentId, taskId: task.id, version: task.version,
    rosterStatus: roster.length ? 'incomplete' : 'missing',
    targetCount: roster.length || null, answers: null,
    unmappedAnswerGroups: unresolved, lastImportedAt: '',
  };
  if (!roster.length || unresolved) {
    return {summary: assertContract('participationSummary', summary)};
  }

  const detail = mapResponses(data, dateIndex, roster, assignments);
  const answers = {yes: 0, maybe: 0, no: 0, unanswered: 0};
  for (const member of results(detail)) answers[categories.get(member.status)]++;
  summary.rosterStatus = 'ready';
  summary.answers = answers;
  return {summary: assertContract('participationSummary', summary), detail};
}

export function participationFields(summary) {
  const assessment = assessParticipation(summary);
  if (!['waiting', 'ready-for-review'].includes(assessment.kind)) throw Error('取り込みが未確定です');
  const {yes, maybe, no, unanswered} = summary.answers;
  const actions = [];
  if (unanswered) actions.push('未回答の家庭に確認する');
  if (maybe) actions.push('△の家庭に出欠を確認する');
  return {
    summary: `○ ${yes}人・△ ${maybe}人・× ${no}人・未回答 ${unanswered}人`,
    state: actions.length ? '返答待ち' : '対応中',
    waiting: actions.length ? '対象の保護者' : '',
    next: actions.join('／') || '回答内容を最終確認する',
  };
}

import {error, result} from './task-update.mjs';

export function participationResult(task, saved, operation, request, now, newVersion) {
  const success = data => result(200, {ok:true, data});
  const current = saved ? {...saved.summary, version:task.version} : null;
  if (operation === 'get') return success({task, summary:current});
  if (operation === 'detail') {
    return success({task, detail:saved ? {date:saved.detail.date, members:results(saved.detail)} : null});
  }
  let prepared;
  try {
    if (typeof request.csv !== 'string' || request.csv.length > 250000) return error('VALIDATION_ERROR');
    prepared = prepareParticipation(task, request);
  } catch {return error('VALIDATION_ERROR');}
  const {summary, detail} = prepared;
  if (operation === 'preview') return success({summary});
  if (operation !== 'confirm' || !detail || typeof request.version !== 'string' || !request.version.trim()) {
    return error('VALIDATION_ERROR');
  }
  // Store only the selected date and mapped answers. Compare the full result, including comments.
  const record = {date:detail.date, roster:detail.roster, answers:detail.answers};
  if (saved && JSON.stringify(saved.detail) === JSON.stringify(record)) {
    return success({summary:current, task, changed:false});
  }
  if (task.version !== request.version) return error('VERSION_CONFLICT');
  try {
    summary.lastImportedAt = now();
    summary.version = newVersion();
    const updated = {...task, ...participationFields(summary), version:summary.version, updated:summary.lastImportedAt};
    assertContract('task', updated);
    return {response:success({summary, task:updated, changed:true}), save:{summary, detail:record}};
  } catch {return error('INTERNAL_ERROR');}
}
