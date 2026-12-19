const assert = require('node:assert/strict');
const vm = require('node:vm');
const fixture = require('../contracts/fixtures/dashboard.valid.json');
const bundle = import('../scripts/build-gas-api.mjs').then(module => module.bundleApi());
const ref = {tournamentId:'winter', taskId:'equipment'};
const patch = {version:'sample-equipment-r1', changes:{summary:'  =変更  '}};

async function backend() {
  const props = {TEAM_EMAIL:'team@example.invalid', DASHBOARD_SPREADSHEET_ID:'test'};
  const state = {active:props.TEAM_EMAIL, effective:props.TEAM_EMAIL, locked:false, opens:0, writes:0,
    rows:['DASHBOARD-V1', ...fixture.data.tournaments.map(item => JSON.stringify(item))]};
  const sheet = {
    getLastRow:() => state.rows.length,
    getRange(row) {
      let written = false;
      return {
        getValues:() => state.rows.map(value => [value]),
        getFormulas:() => [[state.formula || '']],
        setValue(value) {
          assert(state.locked);
          written = true;
          state.writes++;
          state.rows[row-1] = value;
        },
        getFormula:() => state.insertedFormula || '',
        getValue:() => state.externalEdit ?? (state.mismatch && written ? '' : state.rows[row-1]),
      };
    },
  };
  const context = vm.createContext({
    PropertiesService:{getScriptProperties:() => ({getProperty:key => props[key]})},
    Session:{getActiveUser:() => ({getEmail:() => state.active}), getEffectiveUser:() => ({getEmail:() => state.effective})},
    LockService:{getScriptLock:() => ({
      tryLock() {if (state.locked) return false; state.locked = true; return true;},
      releaseLock() {state.locked = false;},
    })},
    Utilities:{getUuid:() => 'v-' + (state.writes + 1)},
    SpreadsheetApp:{
      openById(id) {
        state.opens++;
        assert(state.locked);
        assert.equal(id, 'test');
        return {getSheetByName:name => name === '大会概要_v1' ? sheet : null};
      },
      flush() {if (state.lost) throw new Error('private');},
    },
  });
  vm.runInContext(await bundle, context);
  function invoke(method, ...args) {
    context.params = JSON.stringify(args);
    return JSON.parse(JSON.stringify(vm.runInContext(method + '(...JSON.parse(params))', context)));
  }
  return {props,state, participation:(...args) => invoke("dashboardParticipation", ...args), read:() => invoke('dashboardRead'), write:(request=patch, target=ref) => invoke('dashboardPatch',target,request)};
}

module.exports = {backend,ref,patch};
