import {planSurvey, validSurveys} from '../shared/survey.mjs';
import {participationResult, validateImports} from '../shared/participation.mjs';
import {assertContract, validateContract} from '../shared/validation.mjs';
import {getEditableFields} from '../shared/domain.mjs';
import {error, result, planUpdate} from '../shared/task-update.mjs';

const user = {uid:'office', displayName:'事務局', role:'editor'};
const normalize = email => (email || '').trim().toLowerCase();

function access(action) {
  try {
    const props = PropertiesService.getScriptProperties();
    const allowed = normalize(props.getProperty('TEAM_EMAIL'));
    const active = normalize(Session.getActiveUser().getEmail());
    if (!active) return error('UNAUTHENTICATED');
    if (!allowed || active !== allowed || normalize(Session.getEffectiveUser().getEmail()) !== allowed) {
      return error('FORBIDDEN');
    }
    const id = (props.getProperty('DASHBOARD_SPREADSHEET_ID') || '').trim();
    if (!id || ['SPREADSHEET_ID','PROBE_SPREADSHEET_ID'].some(key => id === (props.getProperty(key) || '').trim())) {
      return error('INTERNAL_ERROR');
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) return error('TEMPORARILY_UNAVAILABLE');
    try {
      const sheet = SpreadsheetApp.openById(id).getSheetByName('大会概要_v1');
      if (!sheet) return error('INTERNAL_ERROR');
      const range = sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), 1);
      const rows = range.getValues();
      if (rows[0][0] !== 'DASHBOARD-V1' || range.getFormulas().some(([formula]) => formula)) {
        return error('INTERNAL_ERROR');
      }
      let stored;
      try {
        stored = rows.slice(1).map(([json]) => JSON.parse(json));
        for (const row of stored) {
          if ('tournament' in row && ((!row.imports?.length && !row.surveys?.length) ||
              !validateImports(row.tournament, row.imports) ||
              !validSurveys(row.tournament, row.surveys ?? []))) {
            return error('INTERNAL_ERROR');
          }
        }
      } catch {return error('INTERNAL_ERROR');}
      const tournaments = stored.map(row => row.tournament ?? row);
      const body = {ok:true, data:{user, tournaments}};
      assertContract('dashboardResponse', body);
      for (const tournament of tournaments) {
        for (const task of tournament.tasks) task.editableFields = getEditableFields(task.source, user.role);
      }
      function commit(index, response, imports = stored[index].imports ?? [], surveys = stored[index].surveys ?? []) {
        const tournament = tournaments[index];
        const json = JSON.stringify(imports.length || surveys.length ? {tournament, imports, surveys} : tournament);
        if (json.length > 49000) return error('INTERNAL_ERROR');
        const cell = sheet.getRange(index + 2, 1);
        // Direct edits do not acquire the script lock. Detect changes since the snapshot.
        if (cell.getFormula() || cell.getValue() !== rows[index + 1][0]) return error('VERSION_CONFLICT');
        cell.setValue(json);
        SpreadsheetApp.flush();
        return cell.getValue() === json ? response : error('TEMPORARILY_UNAVAILABLE');
      }
      return action(body, stored, commit);
    } finally {
      lock.releaseLock();
    }
  } catch {
    // A write may have reached Sheets even if the response was lost.
    return error('TEMPORARILY_UNAVAILABLE');
  }
}

export function load() {
  return access(body => result(200, body));
}

export function update(ref, request) {
  return access((body, _stored, commit) => {
    const records = body.data.tournaments;
    const planned = planUpdate(records, ref, request, () => new Date().toISOString(), () => Utilities.getUuid());
    if (!planned.body.ok || !planned.body.data.changed) return planned;
    const index = records.findIndex(item => item.id === ref.tournamentId);
    const tasks = records[index].tasks;
    tasks[tasks.findIndex(task => task.id === ref.taskId)] = planned.body.data.task;
    return commit(index, planned);
  });
}

export function participation(operation, ref, request) {
  return access((body, stored, commit) => {
    if (!validateContract('taskRef', ref).valid) return error('VALIDATION_ERROR');
    const index = body.data.tournaments.findIndex(t => t.id === ref.tournamentId);
    const task = body.data.tournaments[index]?.tasks.find(t => t.id === ref.taskId);
    if (task?.source !== 'participation') return error('NOT_FOUND');
    const imports = stored[index].imports ?? [];
    const surveys = stored[index].surveys ?? [];
    const url = surveys.find(item => item.taskId === task.id)?.url ?? '';
    if (operation === 'survey') {
      const response = planSurvey(task, url, request, () => new Date().toISOString(), () => Utilities.getUuid());
      if (!response.body.ok || !response.body.data.changed) return response;
      Object.assign(task, response.body.data.task);
      const next = surveys.filter(item => item.taskId !== task.id);
      if (request.url) next.push({taskId:task.id, url:request.url});
      return commit(index, response, imports, next);
    }
    const saved = imports.find(item => item.summary.taskId === task.id);
    const plan = participationResult(task, saved, operation, request,
      () => new Date().toISOString(), () => Utilities.getUuid());
    if (operation === 'detail') plan.body.data.surveyUrl = url;
    if (!plan.save) return plan;
    Object.assign(task, plan.response.body.data.task);
    return commit(index, plan.response, [...imports.filter(item => item !== saved), plan.save]);
  });
}
