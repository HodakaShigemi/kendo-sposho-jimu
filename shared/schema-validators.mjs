import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import schema from '../contracts/v1/dashboard.schema.json' with {type: 'json'};

const ajv = new Ajv2020({allErrors: true, strict: true, ownProperties: true});
addFormats(ajv, {mode: 'full'});
ajv.addSchema(schema);
const names = ['user', 'task', 'tournament', 'dashboardResponse', 'taskRef', 'patchRequest', 'patchResponse', 'errorResponse', 'participationSummary'];
export const validators = new Map(names.map(name => [name, ajv.getSchema(`${schema.$id}#/$defs/${name}`)]));
