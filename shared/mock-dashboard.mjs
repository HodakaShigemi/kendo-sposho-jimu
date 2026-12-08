import fixture from '../contracts/fixtures/dashboard.valid.json' with {type: 'json'};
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
const clone = value => structuredClone(value);
const result = (status, body) => ({status, headers: {'Cache-Control': 'no-store'}, body: clone(body)});
const error = code => result(failures[code][0], {ok: false, error: {code, message: failures[code][1]}});

/** In-memory test adapter. setSession/failNext are test controls, not authenticated API methods. */
export function createDashboardMock({tournaments = fixture.data.tournaments, user = fixture.data.user, allowed = true, now = () => new Date().toISOString()} = {}) {
  assertContract('dashboardResponse', {ok: true, data: {user: fixture.data.user, tournaments}});
  if (typeof now !== 'function' || typeof allowed !== 'boolean') throw new TypeError('Invalid mock options');
  const records = clone(tournaments);
  let session;
  let sequence = 0;
  const versions = new Set(records.flatMap(tournament => tournament.tasks.map(task => task.version)));
  const pendingFailures = [];
  function setSession({user: nextUser, allowed: nextAllowed = true}) {
    if (nextUser !== null) assertContract('user', nextUser);
    if (typeof nextAllowed !== 'boolean') throw new TypeError('Invalid mock session');
    session = {user: clone(nextUser), allowed: nextAllowed};
  }
  setSession({user, allowed});
  const authorize = edit => !session.user ? 'UNAUTHENTICATED' : !session.allowed || edit && session.user.role !== 'editor' ? 'FORBIDDEN' : null;
  const forClient = task => ({...clone(task), editableFields: getEditableFields(task.source, session.user.role)});
  function takeFailure(operation) {
    const index = pendingFailures.findIndex(item => item.operation === operation);
    return index < 0 ? null : pendingFailures.splice(index, 1)[0];
  }
  function failNext(operation, {afterCommit = false} = {}) {
    if (!['loadDashboard', 'updateTask'].includes(operation) || typeof afterCommit !== 'boolean' || operation === 'loadDashboard' && afterCommit) throw new TypeError('Invalid mock failure');
    pendingFailures.push({operation, afterCommit});
  }
  async function loadDashboard() {
    const denied = authorize(false);
    if (denied) return error(denied);
    if (takeFailure('loadDashboard')) return error('TEMPORARILY_UNAVAILABLE');
    const body = {ok: true, data: {user: clone(session.user), tournaments: records.map(tournament => ({...clone(tournament), tasks: tournament.tasks.map(forClient)}))}};
    assertContract('dashboardResponse', body);
    return result(200, body);
  }
  async function updateTask(reference, request) {
    const denied = authorize(true);
    if (denied) return error(denied);
    if (!validateContract('taskRef', reference).valid || !validateContract('patchRequest', request).valid) return error('VALIDATION_ERROR');
    const tournament = records.find(item => item.id === reference.tournamentId);
    const index = tournament?.tasks.findIndex(item => item.id === reference.taskId) ?? -1;
    if (index < 0) return error('NOT_FOUND');
    const current = tournament.tasks[index];
    const fields = getEditableFields(current.source, 'editor');
    if (Object.keys(request.changes).some(field => !fields.includes(field))) return error('VALIDATION_ERROR');
    const changes = Object.fromEntries(Object.entries(request.changes).map(([key, value]) => [key, value.trim()]));
    const candidate = {...current, ...changes};
    if (!validateContract('task', candidate).valid) return error('VALIDATION_ERROR');
    const failure = takeFailure('updateTask');
    if (failure && !failure.afterCommit) return error('TEMPORARILY_UNAVAILABLE');
    const changed = Object.keys(changes).some(key => current[key] !== changes[key]);
    if (changed && current.version !== request.version) return error('VERSION_CONFLICT');
    const stateChanged = candidate.state !== current.state;
    if (changed) {
      try {
        candidate.updated = now();
        assertContract('task', candidate);
      } catch {return error('INTERNAL_ERROR');}
      do {candidate.version = `mock-${++sequence}`;} while (versions.has(candidate.version));
      versions.add(candidate.version);
      tournament.tasks[index] = clone(candidate);
    }
    if (failure?.afterCommit) return error('TEMPORARILY_UNAVAILABLE');
    const body = {ok: true, data: {task: forClient(changed ? candidate : current), changed, stateChanged: changed && stateChanged}};
    assertContract('patchResponse', body);
    return result(200, body);
  }
  return {loadDashboard, updateTask, setSession, failNext};
}
