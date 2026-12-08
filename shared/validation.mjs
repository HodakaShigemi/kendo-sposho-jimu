import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import schema from '../contracts/v1/dashboard.schema.json' with {type: 'json'};
import {graphIssues} from './graph.mjs';

const ajv = new Ajv2020({allErrors: true, strict: true, ownProperties: true});
addFormats(ajv, {mode: 'full'});
ajv.addSchema(schema);
const names = ['user', 'task', 'tournament', 'dashboardResponse', 'taskRef', 'patchRequest', 'patchResponse', 'errorResponse', 'participationSummary'];
const validators = new Map(names.map(name => [name, ajv.getSchema(`${schema.$id}#/$defs/${name}`)]));
export const TEXT_LIMITS = Object.freeze({summary: 500, next: 500, owner: 100, waiting: 100});

export class ContractValidationError extends Error {
  constructor(contract, issues) {
    super(`共通データの形式が正しくありません：${contract}`);
    this.name = 'ContractValidationError';
    this.issues = issues;
  }
}

function jsonIssues(value, path = '', ancestors = new Set(), depth = 0) {
  const invalid = message => [{path, keyword: 'json', message}];
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return [];
  if (typeof value === 'number') return Number.isFinite(value) ? [] : invalid('有限の数値が必要です。');
  if (typeof value !== 'object' || depth > 64 || ancestors.has(value)) return invalid('JSONで表せる値が必要です。');
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return invalid('通常のJSONオブジェクトが必要です。');
  ancestors.add(value);
  const issues = [];
  const keys = Array.isArray(value) ? Array.from({length: value.length}, (_, index) => String(index)) : Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== 'string') {issues.push(...invalid('文字列の項目名が必要です。')); continue;}
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    const at = `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) issues.push({path: at, keyword: 'json', message: '通常のJSON値が必要です。'});
    else issues.push(...jsonIssues(descriptor.value, at, ancestors, depth + 1));
  }
  ancestors.delete(value);
  return issues;
}

function semanticIssues(name, value) {
  const issues = [];
  const issue = (path, message, keyword = 'consistency') => issues.push({path, keyword, message});
  const textLimits = (object, path) => {
    for (const [key, limit] of Object.entries(TEXT_LIMITS)) {
      if (Object.hasOwn(object, key) && object[key].length > limit) issue(`${path}/${key}`, `UTF-16で${limit}文字以内にしてください。`, 'utf16MaxLength');
    }
  };
  const timestamp = (text, path) => {
    if (text && (!Number.isFinite(Date.parse(text)) || new Date(text).toISOString() !== text)) issue(path, 'UTCのISO日時が必要です。');
  };
  const task = (object, path) => {textLimits(object, path); timestamp(object.updated, `${path}/updated`);};
  const tournament = (object, path) => {
    issues.push(...graphIssues(object, path));
    object.tasks.forEach((item, index) => task(item, `${path}/tasks/${index}`));
  };
  if (name === 'task') task(value, '');
  if (name === 'tournament') tournament(value, '');
  if (name === 'patchRequest') textLimits(value.changes, '/changes');
  if (name === 'patchResponse') task(value.data.task, '/data/task');
  if (name === 'dashboardResponse') {
    const seen = new Set();
    value.data.tournaments.forEach((item, index) => {
      if (seen.has(item.id)) issue(`/data/tournaments/${index}/id`, '大会IDが重複しています。');
      seen.add(item.id);
      tournament(item, `/data/tournaments/${index}`);
      if (value.data.user.role === 'viewer') item.tasks.forEach((entry, taskIndex) => {
        if (entry.editableFields.length) issue(`/data/tournaments/${index}/tasks/${taskIndex}/editableFields`, '閲覧者には編集項目を返せません。');
      });
    });
  }
  if (name === 'participationSummary') {
    timestamp(value.lastImportedAt, '/lastImportedAt');
    if (value.rosterStatus === 'ready') {
      const total = Object.values(value.answers).reduce((sum, count) => sum + count, 0);
      if (!Number.isSafeInteger(total) || total !== value.targetCount) issue('/answers', '回答区分の人数合計が対象者数と一致しません。');
    }
  }
  return issues;
}

export function validateContract(name, value) {
  const validator = validators.get(name);
  if (!validator) throw new TypeError(`Unknown contract: ${name}`);
  let issues = jsonIssues(value);
  if (!issues.length && !validator(value)) issues = validator.errors.map(error => ({path: error.instancePath, keyword: error.keyword, message: error.message}));
  if (!issues.length) issues = semanticIssues(name, value);
  return {valid: issues.length === 0, issues};
}

export function assertContract(name, value) {
  const result = validateContract(name, value);
  if (!result.valid) throw new ContractValidationError(name, result.issues);
  return value;
}
