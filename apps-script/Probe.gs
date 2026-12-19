// The client never supplies a spreadsheet ID, range or cell content.
function checkConnection(input) {
  return respond_(() => {
    const properties = requireTeamAccount_();
    const id = (properties.getProperty('PROBE_SPREADSHEET_ID') || '').trim();
    const live = (properties.getProperty('SPREADSHEET_ID') || '').trim();
    if (!id || id === live) throw new UserError_('検証専用シートを設定してください。');
    if (!input || !['read', 'write'].includes(input.action)) {
      throw new UserError_('検証操作を確認してください。');
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) throw new UserError_('検証中です。再度お試しください。');
    try {
      const sheet = SpreadsheetApp.openById(id).getSheetByName('接続確認');
      if (!sheet) throw new UserError_('接続確認シートがありません。');
      const range = sheet.getRange(1, 1, 1, 2);
      const [[marker, revision]] = range.getValues();
      if (marker !== 'GAS-PROBE-V1' || !Number.isSafeInteger(revision) || revision < 0 ||
          range.getFormulas()[0].some(Boolean)) {
        throw new UserError_('検証シートの見出しと連番を確認してください。');
      }
      if (input.action === 'read') return {revision};
      if (input.revision !== revision || !Number.isSafeInteger(revision + 1)) {
        throw new UserError_('連番が変わりました。もう一度読み込んでください。');
      }
      sheet.getRange(1, 2, 1, 1).setValues([[revision + 1]]);
      SpreadsheetApp.flush();
      return {revision: revision + 1};
    } finally {
      lock.releaseLock();
    }
  });
}
