#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

profile=portfolio
region=us-west-2
stack=tournament-dashboard-preview
dist=web/dist
aws_preview() { aws --profile "$profile" --region "$region" --no-cli-pager "$@"; }

# Inspect exactly the files that will be uploaded before touching AWS.
node --input-type=module <<'JS'
import {readdir, readFile} from 'node:fs/promises';
const root = 'web/dist';
const files = await readdir(root, {recursive: true, withFileTypes: true});
const expected = /^(?:index\.html|sw\.js|manifest\.webmanifest|icons\/(?:icon-(?:192|512)|maskable-512|apple-touch-icon)\.png|assets\/[\w-]+\.(?:js|css))$/;
const identifiers = /上戸田|戸田剣道|スポーツ少年団|HodakaShigemi|kendo-sposho-jimu|AIza[\w-]{35}|AKIA[A-Z0-9]{16}/iu;
for (const entry of files) {
  const path = entry.parentPath.slice(root.length + 1);
  const key = [path, entry.name].filter(Boolean).join('/');
  if (entry.isDirectory() && ['assets', 'icons'].includes(key)) continue;
  if (!entry.isFile() || !expected.test(key)) throw new Error('Unexpected preview file: ' + key);
  const data = await readFile(root + '/' + key);
  if (identifiers.test(data.toString('utf8'))) throw new Error('Identifier in preview file: ' + key);
}
for (const key of ['index.html', 'sw.js', 'manifest.webmanifest']) await readFile(root + '/' + key);
console.log('Preview artifact checked.');
JS

aws_preview cloudformation deploy --stack-name "$stack" \
  --template-file infra/aws/mock-preview.json --no-fail-on-empty-changeset

output() {
  aws_preview cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}

bucket=$(output PreviewBucket)
[[ "$bucket" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ && "$bucket" != "None" ]]
destination="s3://$bucket"
# Upload immutable URLs before publishing the index that names them. Keep old hashes
# for any tabs still using the previous worker. Refresh the worker last.
aws_preview s3 cp "$dist/assets/" "$destination/assets/" --recursive --only-show-errors
aws_preview s3 cp "$dist/icons/" "$destination/icons/" --recursive --only-show-errors
aws_preview s3 cp "$dist/manifest.webmanifest" "$destination/manifest.webmanifest" \
  --content-type application/manifest+json --cache-control no-cache --only-show-errors
aws_preview s3 cp "$dist/index.html" "$destination/index.html" \
  --content-type 'text/html; charset=utf-8' --cache-control no-cache --only-show-errors
aws_preview s3 cp "$dist/sw.js" "$destination/sw.js" \
  --content-type 'text/javascript; charset=utf-8' --cache-control no-cache --only-show-errors
output PreviewUrl
