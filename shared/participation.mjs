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
