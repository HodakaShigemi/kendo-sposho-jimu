import {planSurvey} from './survey.mjs';
import fixture from '../contracts/fixtures/dashboard.valid.json' with {type: 'json'};
import {assertContract, validateContract} from './validation.mjs';
import {getEditableFields} from './domain.mjs';
import {participationResult} from './participation.mjs';
import {error, planUpdate} from './task-update.mjs';

const clone = value => structuredClone(value);
const result = (status, body) => ({status, headers: {'Cache-Control': 'no-store'}, body: clone(body)});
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
  const surveys = new Map();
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
    const planned = planUpdate(records, reference, request, now, newVersion);
    if (!planned.body.ok) return planned;
    const failure = takeFailure('updateTask');
    if (failure && !failure.afterCommit) return error('TEMPORARILY_UNAVAILABLE');
    const {task, changed} = planned.body.data;
    if (changed) {
      const tournament = records.find(item => item.id === reference.tournamentId);
      tournament.tasks[tournament.tasks.findIndex(item => item.id === reference.taskId)] = clone(task);
    }
    if (failure) return error('TEMPORARILY_UNAVAILABLE');
    return result(200, planned.body);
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

  async function run(ref, operation, input) {
    return participationRequest(ref, (task, key) => {
      const url = surveys.get(key) ?? '';
      if (operation === 'survey') {
        const response = planSurvey(forClient(task), url, input, now, newVersion);
        if (response.body.ok && response.body.data.changed) {
          Object.assign(task, response.body.data.task);
          surveys.set(key, input.url);
        }
        return clone(response);
      }
      const plan = participationResult(forClient(task), imports.get(key), operation, input, now, newVersion);
      if (operation === 'detail') plan.body.data.surveyUrl = url;
      if (!plan.save) return clone(plan);
      const failure = takeFailure('confirmParticipation');
      if (failure && !failure.afterCommit) return error('TEMPORARILY_UNAVAILABLE');
      Object.assign(task, plan.response.body.data.task);
      imports.set(key, clone(plan.save));
      return failure ? error('TEMPORARILY_UNAVAILABLE') : clone(plan.response);
    });
  }
  const participation = {
    survey: (ref, request) => run(ref, 'survey', request),
    preview: (ref, request) => run(ref, 'preview', request),
    confirm: (ref, request) => run(ref, 'confirm', request),
    get: ref => run(ref, 'get'),
    surveyLink: ref => run(ref, 'detail', {linkOnly:true}),
    detail: ref => run(ref, 'detail'),
  };
  return {loadDashboard, updateTask, setSession, failNext, participation};
}
