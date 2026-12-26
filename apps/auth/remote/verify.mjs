import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';

const root = 'public/mf/';
const manifest = JSON.parse(readFileSync(root + 'mf-manifest.json', 'utf8'));
assert.equal(manifest.name, 'account');
assert.equal(manifest.metaData.remoteEntry.name, 'remote.js');
const entry = manifest.exposes.find(item => item.name === 'Module');
assert.ok(entry);
for (const file of ['remote.js', ...entry.assets.js.sync, ...entry.assets.js.async]) {
  assert.ok(statSync(root + file).size > 0, file);
}
