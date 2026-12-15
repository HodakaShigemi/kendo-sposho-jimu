const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const code = ['Code.gs', 'Setup.gs', 'Probe.gs']
  .map(name => readFileSync('apps-script/' + name, 'utf8')).join('\n');

function createDashboard() {
  const properties = new Map([
    ['TEAM_EMAIL', 'Editor@example.com'],
    ['EDITOR_EMAIL', 'legacy@example.com'],
    ['VIEWER_EMAILS', ' viewer@example.com , another@example.com '],
    ['SPREADSHEET_ID', 'test-sheet'],
  ]);
  const tables = new Map();
  const requests = [];
  let email = 'editor@example.com';
  let runAs;
  let locked = false;
  let writeError = false;
  let reads = 0;
  const probe = {marker: 'GAS-PROBE-V1', revision: 0, formula: ''};

  function getSheet(name) {
    const table = tables.get(name);
    if (!table) return null;
    return {
      getLastRow: () => table.length,
      setFrozenRows() {},
      getRange: (row, column, height, width) => ({
        getValues: () => table.slice(row - 1, row + height - 1).map(cells =>
          Array.from({ length: width }, (_, index) => cells[column + index - 1] ?? '')),
        setValues: values => { table[row - 1] = Array.from(values[0]); },
      }),
    };
  }

  function write(range, values, mode) {
    assert.equal(locked, true);
    assert.equal(mode, 'RAW');
    if (writeError) throw new Error('Mocked Sheets write failure');
    const [, name, column, row] = /^'([^']+)'!([AE])(\d+)/.exec(range);
    const offset = column === 'A' ? 0 : 4;
    const table = tables.get(name);
    Array.from(values).forEach((cells, index) => {
      const position = Number(row) - 1 + index;
      table[position] ??= [];
      table[position].splice(offset, cells.length, ...cells);
    });
    requests.push(range);
  }

  const context = vm.createContext({
    Date,
    console: { error() {} },
    Session: {
      getActiveUser: () => ({ getEmail: () => email }),
      getEffectiveUser: () => ({ getEmail: () => runAs ?? email }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties.get(key) }) },
    SpreadsheetApp: {
      openById(id) {
        reads++;
        if (id === 'probe-sheet') return {
          getSheetByName(name) {
            assert.equal(name, '接続確認');
            return {
              getRange(row, column, height, width) {
                assert.equal(row, 1);
                assert.equal(height, 1);
                if (column === 1 && width === 2) return {
                  getValues: () => [[probe.marker, probe.revision]],
                  getFormulas: () => [['', probe.formula]],
                };
                assert.equal(column, 2);
                assert.equal(width, 1);
                return {setValues([[value]]) {
                  assert.equal(locked, true);
                  if (writeError) throw Error('write failed');
                  probe.revision = value;
                }};
              },
            };
          },
        };
        assert.equal(id, 'test-sheet');
        return {
          getSheetByName: getSheet,
          getSpreadsheetTimeZone: () => 'Asia/Tokyo',
          insertSheet(name) {
            tables.set(name, []);
            return getSheet(name);
          },
        };
      },
      flush() {},
    },
    Utilities: {
      formatDate: date => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(date),
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, data) => createHash(algorithm).update(data).digest(),
      base64EncodeWebSafe: digest => digest.toString('base64url'),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          if (locked) return false;
          locked = true;
          return true;
        },
        waitLock() {
          assert.equal(locked, false);
          locked = true;
        },
        releaseLock() { locked = false; },
      }),
    },
    Sheets: {
      Spreadsheets: {
        Values: {
          update({ values }, id, range, { valueInputOption }) {
            assert.equal(id, 'test-sheet');
            write(range, values, valueInputOption);
          },
          batchUpdate({ data, valueInputOption }, id) {
            assert.equal(id, 'test-sheet');
            for (const { range, values } of data) write(range, values, valueInputOption);
          },
        },
      },
    },
  });
  vm.runInContext(code, context);
  context.initializeDemoDashboard_();
  return {
    context, tables, requests, properties, probe,
    setUser: (value, effective) => { email = value; runAs = effective; },
    setWriteError: value => { writeError = value; },
    getReads: () => reads,
  };
}

test('checks the Google identity and role before accessing the spreadsheet', () => {
  const { context, setUser, getReads, properties } = createDashboard();
  const reads = getReads();
  for (const [active, effective] of [
    ['', 'editor@example.com'],
    ['unlisted@example.com'],
    ['viewer@example.com'],
    ['legacy@example.com'],
    ['editor@example.com', 'unlisted@example.com'],
    ['viewer@example.com', 'editor@example.com'],
  ]) {
    setUser(active, effective);
    assert.equal(context.loadDashboard().ok, false);
    assert.equal(context.saveTask({}).ok, false);
  }
  assert.equal(getReads(), reads);

  setUser('editor@example.com');
  properties.delete('TEAM_EMAIL');
  assert.equal(context.loadDashboard().ok, false);
  assert.equal(context.saveTask({}).ok, false);
  assert.equal(getReads(), reads);
  properties.set('TEAM_EMAIL', ' editor@example.com ');
  setUser('EDITOR@EXAMPLE.COM');
  assert.equal(context.loadDashboard().canEdit, true);
});

test('persists the right tournament task and safely handles a repeated save', () => {
  const { context, requests } = createDashboard();
  const initial = context.loadDashboard();
  const [first, second] = initial.tournaments;
  const input = { ...second.tasks[0], state: '完了', summary: '=これはそのまま保存する' };
  const initialWrites = requests.length;

  const saved = context.saveTask(input);
  assert.equal(saved.ok, true);
  assert.equal(saved.stateChanged, true);
  assert.equal(saved.task.summary, input.summary);
  assert.ok(Number.isFinite(Date.parse(saved.task.updated)));
  assert.notEqual(saved.task.version, input.version);

  const retry = context.saveTask(input);
  assert.equal(retry.ok, true);
  assert.equal(retry.changed, false);
  assert.equal(retry.stateChanged, false);
  assert.equal(requests.length, initialWrites + 1);

  const reloaded = context.loadDashboard().tournaments;
  assert.equal(reloaded[0].tasks[0].state, first.tasks[0].state);
  assert.equal(reloaded[1].tasks[0].summary, input.summary);
  assert.equal(reloaded[1].tasks[0].state, '完了');
});

test('rejects stale edits and invalid fields without saving', () => {
  const { context, requests, tables } = createDashboard();
  const task = context.loadDashboard().tournaments[0].tasks[0];
  const initialWrites = requests.length;
  for (const change of [
    { state: '未定' }, { due: '2027-02-29' }, { owner: '  ' }, { summary: 'a'.repeat(501) },
  ]) {
    assert.equal(context.saveTask({ ...task, ...change }).ok, false);
  }

  tables.get('業務')[1][5] = 'シート側で更新';
  assert.equal(context.saveTask({ ...task, state: '完了' }).ok, false);
  assert.equal(requests.length, initialWrites);
  assert.equal(context.loadDashboard().tournaments[0].tasks[0].summary, 'シート側で更新');
});

test('a failed write releases the lock and can be retried', () => {
  const { context, setWriteError } = createDashboard();
  const task = context.loadDashboard().tournaments[0].tasks[0];
  const input = { ...task, state: '完了' };
  setWriteError(true);
  assert.equal(context.saveTask(input).ok, false);
  assert.equal(context.loadDashboard().tournaments[0].tasks[0].state, task.state);
  setWriteError(false);
  assert.equal(context.saveTask(input).stateChanged, true);
});

test('normalizes sheet-entered dates and preserves existing rows during setup', () => {
  const { context, tables } = createDashboard();
  const taskRow = tables.get('業務')[1];
  taskRow[9] = new Date('2027-11-22T15:00:00Z');
  taskRow[10] = new Date('2027-11-23T04:00:00Z');
  const task = context.loadDashboard().tournaments[0].tasks[0];
  assert.equal(task.due, '2027-11-23');
  assert.equal(task.updated, '2027-11-23T04:00:00.000Z');
  context.initializeDashboard_();
  assert.throws(() => context.initializeDemoDashboard_(), /空のシート/);
  assert.equal(context.loadDashboard().tournaments[0].tasks[0].version, task.version);
});

test('client script parses and deployment requires a signed-in user', () => {
  const html = readFileSync('apps-script/Index.html', 'utf8');
  assert.doesNotThrow(() => new vm.Script(html.match(/<script>([\s\S]+)<\/script>/)[1]));
  const manifest = JSON.parse(readFileSync('apps-script/appsscript.json', 'utf8'));
  assert.deepEqual(manifest.webapp, { executeAs: 'USER_ACCESSING', access: 'ANYONE' });
});

test('probe rejects unauthorized identities and the production sheet before opening anything', () => {
  const {context, properties, setUser, getReads} = createDashboard();
  const before = getReads();
  const read = () => context.checkConnection({action: 'read'});
  assert.equal(read().ok, false);
  properties.set('PROBE_SPREADSHEET_ID', 'test-sheet');
  assert.equal(read().ok, false);
  properties.set('PROBE_SPREADSHEET_ID', 'probe-sheet');
  setUser('viewer@example.com');
  assert.equal(read().ok, false);
  assert.equal(context.checkConnection({action: 'write', revision: 0}).ok, false);
  assert.equal(getReads(), before);
});

test('probe only increments the marked counter and detects competing updates and failures', () => {
  const {context, properties, probe, setWriteError} = createDashboard();
  properties.set('PROBE_SPREADSHEET_ID', 'probe-sheet');
  const write = revision => context.checkConnection({action: 'write', revision});
  probe.marker = 'wrong';
  assert.equal(write(0).ok, false);
  probe.marker = 'GAS-PROBE-V1';
  probe.formula = '=0';
  assert.equal(write(0).ok, false);
  probe.formula = '';
  setWriteError(true);
  assert.equal(write(0).ok, false);
  setWriteError(false);
  assert.equal(write(0).revision, 1);
  assert.equal(write(0).ok, false);
  assert.equal(context.checkConnection({action: 'read'}).revision, 1);
});
