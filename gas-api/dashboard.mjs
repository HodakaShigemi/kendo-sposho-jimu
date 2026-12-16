import {assertContract} from '../shared/validation.mjs';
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
      const tournaments = rows.slice(1).map(([json]) => JSON.parse(json));
      const body = {ok:true, data:{user, tournaments}};
      assertContract('dashboardResponse', body);
      for (const tournament of tournaments) {
        for (const task of tournament.tasks) task.editableFields = getEditableFields(task.source, user.role);
      }
      return action(sheet, body);
    } finally {
      lock.releaseLock();
    }
  } catch {
    // A write may have reached Sheets even if the response was lost.
    return error('TEMPORARILY_UNAVAILABLE');
  }
}

export function load() {
  return access((_sheet, body) => result(200, body));
}

export function update(ref, request) {
  return access((sheet, body) => {
    const records = body.data.tournaments;
    const planned = planUpdate(records, ref, request, () => new Date().toISOString(), () => Utilities.getUuid());
    if (!planned.body.ok || !planned.body.data.changed) return planned;
    const index = records.findIndex(item => item.id === ref.tournamentId);
    const tasks = records[index].tasks;
    tasks[tasks.findIndex(task => task.id === ref.taskId)] = planned.body.data.task;
    // Replace a tournament and its task version atomically in one non-formula cell.
    const json = JSON.stringify(records[index]);
    if (json.length > 49000) return error('INTERNAL_ERROR');
    const cell = sheet.getRange(index + 2, 1);
    cell.setValue(json);
    SpreadsheetApp.flush();
    if (cell.getValue() !== json) return error('TEMPORARILY_UNAVAILABLE');
    return planned;
  });
}
