// Compile JSON Schema at build time; the browser never needs unsafe-eval.
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import standaloneCode from 'ajv/dist/standalone/index.js';
import {build} from 'esbuild';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import schema from '../contracts/v1/dashboard.schema.json' with {type: 'json'};

const ajv = new Ajv2020({allErrors: true, strict: true, ownProperties: true, code: {source: true}});
addFormats(ajv, {mode: 'full'});
ajv.addSchema(schema);
const names = ['user', 'task', 'tournament', 'dashboardResponse', 'taskRef', 'patchRequest', 'patchResponse', 'errorResponse', 'participationSummary'];
const exports = Object.fromEntries(names.map(name => [name, `${schema.$id}#/$defs/${name}`]));
const code = standaloneCode(ajv, exports) + '\nexports.validators = new Map(' + JSON.stringify(names) + '.map(name => [name, exports[name]]));\n';
await mkdir('web/.generated', {recursive: true});
const result = await build({stdin: {contents: code, resolveDir: process.cwd(), sourcefile: 'validators.cjs', loader: 'js'}, bundle: true, platform: 'browser', format: 'esm', write: false});
// Keep the generated module's default export behind the shared named-export adapter.
// Bundling GAS while Vite serves the check page must not reload a live session.
async function writeChanged(path, content) {
  try {
    if (await readFile(path, 'utf8') === content) return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeFile(path, content);
}
await writeChanged('web/.generated/validators-module.mjs', result.outputFiles[0].text);
await writeChanged('web/.generated/validators.mjs', "import compiled from './validators-module.mjs';\nexport const validators = compiled.validators;\n");
