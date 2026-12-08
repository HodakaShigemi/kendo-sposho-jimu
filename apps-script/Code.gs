const TOURNAMENT_COLUMNS = ['id', 'name', 'date', 'place'];
const TASK_COLUMNS = [
  'tournamentId', 'id', 'name', 'dependsOn', 'state', 'summary',
  'next', 'owner', 'waiting', 'due', 'updated',
];
const STATUSES = ['未着手', '対応中', '返答待ち', '完了', '対象外'];
const TEXT_LIMITS = { summary: 500, next: 500, owner: 100, waiting: 100 };

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('大会の準備')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function loadDashboard() {
  return respond_(() => {
    const config = authorize_();
    const spreadsheet = SpreadsheetApp.openById(config.sheetId);
    const tournaments = readRows_(spreadsheet, '大会', TOURNAMENT_COLUMNS)
      .map(({ record }) => ({ ...record, tasks: [] }));
    const byId = new Map(tournaments.map(tournament => [tournament.id, tournament]));
    for (const { record } of readRows_(spreadsheet, '業務', TASK_COLUMNS)) {
      const tournament = byId.get(record.tournamentId);
      if (!tournament) throw new Error('Unknown tournament for task: ' + record.id);
      tournament.tasks.push(taskForClient_(record));
    }
    return { canEdit: config.canEdit, tournaments };
  });
}

function saveTask(input) {
  return respond_(() => {
    const { sheetId } = authorize_(true);
    const values = validateUpdate_(input);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) throw new UserError_('保存処理が混み合っています。もう一度お試しください。');

    try {
      const spreadsheet = SpreadsheetApp.openById(sheetId);
      const existing = readRows_(spreadsheet, '業務', TASK_COLUMNS)
        .find(({ record }) => record.tournamentId === input.tournamentId && record.id === input.id);
      if (!existing) throw new UserError_('この業務が見つかりません。画面を開き直してください。');

      const { record, row } = existing;
      const changed = Object.keys(values).some(key => values[key] !== record[key]);
      if (changed && taskVersion_(record) !== input.version) {
        throw new UserError_('別の画面で更新されています。入力内容を控え、画面を開き直してください。');
      }
      const stateChanged = values.state !== record.state;
      if (changed) {
        Object.assign(record, values, { updated: new Date().toISOString() });
        const columns = TASK_COLUMNS.slice(4);
        Sheets.Spreadsheets.Values.update(
          { values: [columns.map(column => record[column])] },
          sheetId,
          "'業務'!E" + row + ':K' + row,
          { valueInputOption: 'RAW' },
        );
      }
      return { task: taskForClient_(record), changed, stateChanged };
    } finally {
      lock.releaseLock();
    }
  });
}

class UserError_ extends Error {}

function respond_(action) {
  try {
    return { ok: true, ...action() };
  } catch (error) {
    if (error instanceof UserError_) return { ok: false, message: error.message };
    console.error(error);
    return { ok: false, message: 'データを処理できませんでした。時間をおいてお試しください。' };
  }
}

function authorize_(requireEdit = false) {
  const properties = PropertiesService.getScriptProperties();
  const normalize = value => (value || '').trim().toLowerCase();
  const email = normalize(Session.getActiveUser().getEmail());
  const effectiveEmail = normalize(Session.getEffectiveUser().getEmail());
  const editor = normalize(properties.getProperty('EDITOR_EMAIL'));
  const viewers = (properties.getProperty('VIEWER_EMAILS') || '').split(',').map(normalize);
  const canEdit = Boolean(email && email === editor);
  if (!email || email !== effectiveEmail || !(canEdit || (!requireEdit && viewers.includes(email)))) {
    throw new UserError_(requireEdit ? '更新権限がありません。' : '閲覧を許可された Google アカウントで開いてください。');
  }

  const sheetId = (properties.getProperty('SPREADSHEET_ID') || '').trim();
  if (!sheetId) throw new UserError_('保存先が設定されていません。管理者にご連絡ください。');
  return { canEdit, sheetId };
}

function readRows_(spreadsheet, name, columns) {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet || sheet.getLastRow() === 0) throw new Error('Missing sheet or headers: ' + name);
  const [header, ...rows] = sheet.getRange(1, 1, sheet.getLastRow(), columns.length).getValues();
  if (columns.some((column, index) => header[index] !== column)) {
    throw new Error('Unexpected headers: ' + name);
  }

  const seen = new Set();
  return rows.flatMap((cells, index) => {
    if (cells.every(value => value === '')) return [];
    const record = Object.fromEntries(columns.map((column, columnIndex) => {
      const value = cells[columnIndex];
      const text = value instanceof Date
        ? column === 'updated'
          ? value.toISOString()
          : Utilities.formatDate(value, spreadsheet.getSpreadsheetTimeZone(), 'yyyy-MM-dd')
        : String(value);
      return [column, text];
    }));
    const key = JSON.stringify([record.tournamentId, record.id]);
    if (!record.id || seen.has(key)) throw new Error('Missing or duplicate ID: ' + name + ' row ' + (index + 2));
    seen.add(key);
    return [{ record, row: index + 2 }];
  });
}

function taskVersion_(record) {
  const data = JSON.stringify(TASK_COLUMNS.map(column => record[column]));
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, data));
}

function taskForClient_(record) {
  return {
    ...record,
    dependsOn: record.dependsOn.split(',').map(id => id.trim()).filter(Boolean),
    version: taskVersion_(record),
  };
}

function validateUpdate_(input) {
  if (!input || !['tournamentId', 'id', 'version'].every(key =>
    typeof input[key] === 'string' && input[key].length > 0 && input[key].length <= 100)) {
    throw new UserError_('業務を確認できません。画面を開き直してください。');
  }
  if (!STATUSES.includes(input.state)) throw new UserError_('状態を選び直してください。');

  const values = { state: input.state };
  for (const [key, limit] of Object.entries(TEXT_LIMITS)) {
    if (typeof input[key] !== 'string' || input[key].length > limit) {
      throw new UserError_('入力内容が長すぎるか、形式が正しくありません。');
    }
    values[key] = input[key].trim();
  }
  if (!values.summary || !values.owner) throw new UserError_('今の状況と担当を入力してください。');

  const due = input.due;
  if (due !== '') {
    const date = typeof due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due)
      ? new Date(due + 'T00:00:00Z')
      : null;
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== due) {
      throw new UserError_('期限の日付を確認してください。');
    }
  }
  values.due = due;
  return values;
}
