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
  const answers = countAnswers(results(detail));
  summary.rosterStatus = 'ready';
  summary.answers = answers;
  return {summary: assertContract('participationSummary', summary), detail};
}

export function matchesAnswers(members, answers) {
  if (!members.every(member => categories.has(member.status))) return false;
  const counts = countAnswers(members);
  return Object.keys(counts).every(key => counts[key] === answers?.[key]);
}

function countAnswers(members) {
  const counts = {yes:0, maybe:0, no:0, unanswered:0};
  for (const member of members) {
    const key = categories.get(member.status);
    if (!key) throw Error('回答記号を確認してください');
    counts[key]++;
  }
  return counts;
}

// Owner/due edits can advance the task version without changing the import version.
export function validateImports(tournament, imports) {
  if (!Array.isArray(imports)) return false;
  const seen = new Set();
  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  for (const item of imports) {
    const {summary, detail} = item;
    assertContract('participationSummary', summary);
    const task = tournament.tasks.find(t => t.id === summary.taskId);
    if (summary.tournamentId !== tournament.id || task?.source !== 'participation' ||
        seen.has(task.id) || !summary.lastImportedAt || !summary.answers ||
        !nonempty(detail.date) || !Array.isArray(detail.roster) || detail.roster.length !== summary.targetCount ||
        !detail.answers || typeof detail.answers !== 'object' || Array.isArray(detail.answers)) return false;
    seen.add(task.id);
    const ids = new Set();
    for (const {id,name} of detail.roster) {
      if (!nonempty(id) || !nonempty(name) || ids.has(id)) return false;
      ids.add(id);
    }
    for (const [id, answer] of Object.entries(detail.answers)) {
      if (!ids.has(id) || !categories.has(answer?.status) ||
          typeof answer.respondent !== 'string' || typeof answer.comment !== 'string') return false;
    }
    if (!matchesAnswers(results(detail),summary.answers)) return false;
    if (!matchesParticipationTask(task, summary)) return false;
  }
  return true;
}

export function matchesParticipationTask(task, summary) {
  return summary.rosterStatus === 'ready' && summary.targetCount > 0 && !!summary.lastImportedAt &&
    Object.entries(participationFields(summary)).every(([key,value]) => task[key] === value);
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
  if (operation === 'detail' && request?.linkOnly === true) return success({task});
  const current = saved ? {...saved.summary, version:task.version} : null;
  if (operation === 'get') return success({task, summary:current});
  if (operation === 'detail') {
    return success({task, summary:current, detail:saved ? {date:saved.detail.date, members:results(saved.detail)} : null});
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
