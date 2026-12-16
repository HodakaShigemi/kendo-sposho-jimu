import {build} from 'esbuild';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import './generate-validators.mjs';
import fixture from '../contracts/fixtures/dashboard.valid.json' with {type:'json'};

export async function bundleApi() {
  const built = await build({
    entryPoints:['gas-api/dashboard.mjs'], format:'iife', globalName:'DashboardV1',
    bundle:true, write:false, target:'es2020', minify:true,
    plugins:[{name:'compiled-contracts', setup(builder) {
      builder.onResolve({filter:/^\.\/schema-validators\.mjs$/},
        () => ({path:resolve('web/.generated/validators.mjs')}));
    }}],
  });
  return built.outputFiles[0].text + `
function dashboardParticipation(operation, reference, input) { return DashboardV1.participation(operation, reference, input); }
function dashboardRead() { return DashboardV1.load(); }
function dashboardPatch(reference, request) { return DashboardV1.update(reference, request); }
`;
}

if (process.argv[1] === import.meta.filename) {
  const folder = 'build/gas-api';
  await mkdir(folder, {recursive:true});
  const rows = fixture.data.tournaments.map(item => JSON.stringify(item));
  await writeFile('build/dashboard-sample.tsv', ['DASHBOARD-V1', ...rows, ''].join('\n'));
  await writeFile(folder + '/Dashboard.gs', await bundleApi());
  await writeFile(folder + '/appsscript.json', JSON.stringify({
    timeZone:'Asia/Tokyo', runtimeVersion:'V8', executionApi:{access:'MYSELF'},
    oauthScopes:['https://www.googleapis.com/auth/userinfo.email','https://www.googleapis.com/auth/spreadsheets'],
  }, null, 2));
}
