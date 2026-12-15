import fixture from '../contracts/fixtures/dashboard.valid.json' with {type: 'json'};
import {assertContract, validateContract} from './validation.mjs';
import {getEditableFields} from './domain.mjs';
import {prepareParticipation, participationFields} from './participation.mjs';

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
  const teamUid = user?.uid ?? fixture.data.user.uid;
  let session;
  let sequence = 0;
  const versions = new Set(records.flatMap(tournament => tournament.tasks.map(task => task.version)));
  const pendingFailures = [];
  const imports = new Map();
  function newVersion() {
    let version;
    do {version = `mock-${++sequence}`;} while (versions.has(version));
    versions.add(version);
    return version;
  }
  function setSession({user: nextUser, allowed: nextAllowed = true}) {
    if (nextUser !== null) assertContract('user', nextUser);
    if (typeof nextAllowed !== 'boolean') throw new TypeError('Invalid mock session');
    session = {user: clone(nextUser), allowed: nextAllowed};
  }
  setSession({user, allowed});
  function authorize() {
    if (!session.user) return 'UNAUTHENTICATED';
    if (!session.allowed || session.user.uid !== teamUid || session.user.role !== 'editor') return 'FORBIDDEN';
    return null;
  }
  const forClient = task => ({...clone(task), editableFields: getEditableFields(task.source, session.user.role)});
  function takeFailure(operation) {
    const index = pendingFailures.findIndex(item => item.operation === operation);
    return index < 0 ? null : pendingFailures.splice(index, 1)[0];
  }
  function failNext(operation, {afterCommit = false} = {}) {
    if (!['loadDashboard', 'updateTask', 'confirmParticipation'].includes(operation) || typeof afterCommit !== 'boolean' || operation === 'loadDashboard' && afterCommit) throw new TypeError('Invalid mock failure');
    pendingFailures.push({operation, afterCommit});
  }
  async function loadDashboard() {
    const denied = authorize();
    if (denied) return error(denied);
    if (takeFailure('loadDashboard')) return error('TEMPORARILY_UNAVAILABLE');
    const body = {ok: true, data: {user: clone(session.user), tournaments: records.map(tournament => ({...clone(tournament), tasks: tournament.tasks.map(forClient)}))}};
    assertContract('dashboardResponse', body);
    return result(200, body);
  }
  async function updateTask(reference, request) {
    const denied = authorize();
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
      candidate.version = newVersion();
      tournament.tasks[index] = clone(candidate);
    }
    if (failure?.afterCommit) return error('TEMPORARILY_UNAVAILABLE');
    const body = {ok: true, data: {task: forClient(changed ? candidate : current), changed, stateChanged: changed && stateChanged}};
    assertContract('patchResponse', body);
    return result(200, body);
  }
  // Only explicitly connected tasks accept imports. Never guess from a name or ID.
  function participationRequest(ref, action) {
    const denied = authorize();
    if (denied) return error(denied);
    if (!validateContract('taskRef', ref).valid) return error('VALIDATION_ERROR');
    const tournament = records.find(item => item.id === ref.tournamentId);
    const task = tournament?.tasks.find(item => item.id === ref.taskId);
    if (!task || task.source !== 'participation') return error('NOT_FOUND');
    return action(task, JSON.stringify([ref.tournamentId, ref.taskId]));
  }

  async function getParticipation(ref) {
    return participationRequest(ref, (task, key) => {
      const saved = imports.get(key);
      const summary = saved ? {...saved.summary, version: task.version} : null;
      return result(200, {ok: true, data: {summary, task: forClient(task)}});
    });
  }

  async function importParticipation(ref, request, confirm) {
    return participationRequest(ref, (task, key) => {
      let prepared;
      try {
        prepared = prepareParticipation(task, request);
      } catch {
        return error('VALIDATION_ERROR');
      }
      const {summary, detail} = prepared;
      if (!confirm) return result(200, {ok: true, data: {summary}});
      if (!detail || typeof request.version !== 'string' || !request.version.trim()) return error('VALIDATION_ERROR');

      // Compare actual member answers, not just counts. Retries after a lost
      // response must not advance the clock or overwrite a later import.
      const previous = imports.get(key);
      if (previous && JSON.stringify(previous.detail) === JSON.stringify(detail)) {
        return result(200, {ok: true, data: {
          summary: {...previous.summary, version: task.version}, task: forClient(task), changed: false,
        }});
      }
      if (request.version !== task.version) return error('VERSION_CONFLICT');
      const failure = takeFailure('confirmParticipation');
      if (failure && !failure.afterCommit) return error('TEMPORARILY_UNAVAILABLE');
      let candidate;
      try {
        summary.lastImportedAt = now();
        candidate = {...task, ...participationFields(summary), updated: summary.lastImportedAt};
        assertContract('task', candidate);
      } catch {return error('INTERNAL_ERROR');}
      candidate.version = summary.version = newVersion();
      Object.assign(task, candidate);
      imports.set(key, {summary, detail});
      if (failure) return error('TEMPORARILY_UNAVAILABLE');
      return result(200, {ok: true, data: {summary, task: forClient(task), changed: true}});
    });
  }
  const participation = {
    preview: (ref, request) => importParticipation(ref, request, false),
    confirm: (ref, request) => importParticipation(ref, request, true),
    get: getParticipation,
  };
  return {loadDashboard, updateTask, setSession, failNext, participation};
}
