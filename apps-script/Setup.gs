function initializeDashboard_() {
  prepareDashboard_(false);
}

function initializeDemoDashboard_() {
  prepareDashboard_(true);
}

function prepareDashboard_(useSamples) {
  const { sheetId } = authorize_(true);
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const spreadsheet = SpreadsheetApp.openById(sheetId);
    const sheets = [['大会', TOURNAMENT_COLUMNS], ['業務', TASK_COLUMNS]];
    for (const [name, columns] of sheets) {
      const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
      if (sheet.getLastRow() === 0) {
        sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
        sheet.setFrozenRows(1);
      }
    }
    SpreadsheetApp.flush();
    const [tournaments, tasks] = sheets.map(([name, columns]) => readRows_(spreadsheet, name, columns));
    if (!useSamples) return;
    if (tournaments.length || tasks.length) {
      throw new Error('サンプルを登録するには、大会・業務ともにデータが空のシートを使ってください。');
    }

    const samples = demoTournaments_();
    const tournamentValues = samples.map(tournament => TOURNAMENT_COLUMNS.map(column => tournament[column]));
    const taskValues = samples.flatMap(tournament => tournament.tasks.map(task => TASK_COLUMNS.map(column => {
      if (column === 'tournamentId') return tournament.id;
      if (column === 'dependsOn') return task.dependsOn.join(',');
      return task[column] || '';
    })));
    Sheets.Spreadsheets.Values.batchUpdate({
      valueInputOption: 'RAW',
      data: [
        { range: "'大会'!A2:D" + (tournamentValues.length + 1), values: tournamentValues },
        { range: "'業務'!A2:K" + (taskValues.length + 1), values: taskValues },
      ],
    }, sheetId);
  } finally {
    lock.releaseLock();
  }
}

function demoTournaments_() {
  return [
    {
      id: 'winter', name: '冬季交流大会（サンプル）', date: '2027-12-05', place: '市民体育館（仮）',
      tasks: [
        { id: 'attendance', name: '参加確認', state: '返答待ち', summary: '参加可否の回答があと3名', next: '未回答の家庭へ確認する', owner: '事務局', waiting: '対象の保護者', due: '2027-11-23', dependsOn: [] },
        { id: 'team', name: '選手・オーダー', state: '未着手', summary: '参加可能者の確認後に選抜を相談', next: '担当の先生へ選抜を相談する', owner: '先生・事務局', due: '2027-11-25', dependsOn: ['attendance'] },
        { id: 'entry', name: '申込手続き', state: '対応中', summary: '団体情報と必要書類を確認中', next: '申込書を記入する', owner: '事務局', due: '2027-11-27', dependsOn: [] },
      ],
    },
    {
      id: 'newyear', name: '新春剣道大会（サンプル）', date: '2028-01-16', place: '総合体育館（仮）',
      tasks: [
        { id: 'attendance', name: '参加確認', state: '未着手', summary: '対象者と回答期限を決める', next: '参加確認の案内を用意する', owner: '事務局', due: '2027-12-04', dependsOn: [] },
        { id: 'judges', name: '先生の確保', state: '完了', summary: '審判・監督の先生が決定', owner: '事務局', due: '2027-12-10', dependsOn: [] },
        { id: 'helpers', name: '保護者の係', state: '対象外', summary: 'この大会での保護者の係は不要', owner: '事務局', dependsOn: [] },
      ],
    },
  ];
}
