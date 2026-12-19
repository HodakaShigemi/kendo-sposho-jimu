import {assertContract} from './validation.mjs';

const manualFields = Object.freeze(['state', 'summary', 'next', 'owner', 'waiting', 'due', 'priority']);
const participationFields = Object.freeze(['owner', 'due', 'priority']);
export const isPending = task => !['完了', '対象外'].includes(task.state);

export function getEditableFields(source, role) {
  if (!['manual', 'participation'].includes(source) || !['editor', 'viewer'].includes(role)) throw new TypeError('Unknown source or role');
  return role === 'viewer' ? [] : [...(source === 'participation' ? participationFields : manualFields)];
}

export function analyzeTournament(tournament) {
  assertContract('tournament', tournament);
  const byId = new Map(tournament.tasks.map(task => [task.id, task]));
  const counts = {ready: 0, reply: 0, blocked: 0, done: 0};
  const tasks = tournament.tasks.map(task => {
    const blockerIds = task.dependsOn.filter(id => isPending(byId.get(id)));
    let kind, label;
    if (!isPending(task)) {kind = 'done'; label = task.state;}
    else if (blockerIds.length) {kind = 'blocked'; label = '前提待ち';}
    else if (task.state === '返答待ち') {kind = 'reply'; label = '返答待ち';}
    else {kind = 'ready'; label = task.state === '対応中' ? '対応中' : '着手可';}
    counts[kind]++;
    return {id: task.id, kind, label, blockerIds: kind === 'blocked' ? blockerIds : []};
  });
  return {tasks, counts};
}

// Eligibility is only a prerequisite for completion; this function never changes a task.
export function assessParticipation(summary) {
  assertContract('participationSummary', summary);
  const unknown = {answeredCount: null, unansweredCount: null, undecidedCount: null, canComplete: false};
  if (summary.rosterStatus === 'missing') return {kind: 'needs-roster', ...unknown};
  if (summary.rosterStatus === 'incomplete') return {kind: 'needs-mapping', ...unknown};
  const {yes, maybe, no, unanswered} = summary.answers;
  return {
    kind: summary.targetCount === 0 ? 'no-targets' : summary.lastImportedAt === '' ? 'needs-import' : unanswered || maybe ? 'waiting' : 'ready-for-review',
    answeredCount: yes + maybe + no,
    unansweredCount: unanswered,
    undecidedCount: maybe,
    canComplete: summary.targetCount > 0 && unanswered === 0 && maybe === 0 && summary.unmappedAnswerGroups === 0 && summary.lastImportedAt !== '',
  };
}
