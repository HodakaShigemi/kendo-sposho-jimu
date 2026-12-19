import {assertContract, validateContract} from './validation.mjs';
import {getEditableFields} from './domain.mjs';

const failures = Object.freeze({
  VALIDATION_ERROR: [400, '入力内容を確認してください。'],
  UNAUTHENTICATED: [401, 'ログインしてください。'],
  FORBIDDEN: [403, 'この操作を行う権限がありません。'],
  NOT_FOUND: [404, '対象の業務が見つかりません。'],
  VERSION_CONFLICT: [409, '別の画面で更新されています。入力を残したまま最新情報を確認してください。'],
  TEMPORARILY_UNAVAILABLE: [503, '処理を完了できませんでした。最新情報を確認して再操作してください。'],
  INTERNAL_ERROR: [500, 'データを処理できませんでした。']
});

export const result = (status, body) => ({status, headers: {'Cache-Control': 'no-store'}, body});
export const error = code => result(failures[code][0], {ok: false, error: {code, message: failures[code][1]}});

// Validate a proposed patch without mutating stored records. The caller owns the lock and commit.
export function planUpdate(records, reference, request, now, newVersion) {
  if (!validateContract('taskRef', reference).valid || !validateContract('patchRequest', request).valid) return error('VALIDATION_ERROR');
  const tournament = records.find(item => item.id === reference.tournamentId);
  const index = tournament?.tasks.findIndex(item => item.id === reference.taskId) ?? -1;
  if (index < 0) return error('NOT_FOUND');
  const current = tournament.tasks[index];
  const fields = getEditableFields(current.source, 'editor');
  if (Object.keys(request.changes).some(field => !fields.includes(field))) return error('VALIDATION_ERROR');
  const changes = Object.fromEntries(Object.entries(request.changes).map(([key, value]) => [key, (typeof value === 'string' ? value.trim() : value)]));
  const candidate = {...current, ...changes, editableFields: fields};
  if (!validateContract('task', candidate).valid) return error('VALIDATION_ERROR');
  const changed = Object.keys(changes).some(key => current[key] !== changes[key]);
  if (changed && current.version !== request.version) return error('VERSION_CONFLICT');
  const stateChanged = candidate.state !== current.state;
  if (changed) {
    try {
      candidate.updated = now();
      assertContract('task', candidate);
    } catch {return error('INTERNAL_ERROR');}
    candidate.version = newVersion();
  }
  const body = {ok:true, data:{task:candidate, changed, stateChanged:changed && stateChanged}};
  assertContract('patchResponse', body);
  return result(200, body);
}
