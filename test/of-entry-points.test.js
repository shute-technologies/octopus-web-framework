// RD-41: the new API is its own entry point, so a host that uses only the old API (the exported player) bundles none of it:
// the CJS lib cannot be tree-shaken, and index.js's require graph must stay the old API's plus the 1.8 seams.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const newApi = ['OFDevice', 'OFProgram', 'OFProgramError', 'OFBuffer', 'OFTexture', 'OFPipeline', 'OFQuadBatch',
  'OFStateCacheV2', 'OFDeviceRenderTarget', 'createDeviceCounters', 'attributeTypeBytes', 'attributeGLType', 'layoutId', 'offsetsOf'];

/** The files lib/<entry> loads, transitively, from a fresh process. */
function loadedBy(entry) {
  const script = `require(${JSON.stringify(path.join(root, 'lib', entry))});
    const own = Object.keys(require.cache).filter((f) => f.startsWith(${JSON.stringify(path.join(root, 'lib'))}));
    console.log(JSON.stringify(own));`;

  return JSON.parse(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }));
}

test('the package entry exports none of the new API', () => {
  const lib = require('../lib/index.js');

  for (const name of newApi) { assert.equal(name in lib, false, name); }
});

test('the package entry\'s require graph loads no modules/octopus2 file, and no old-API source imports it', () => {
  const loaded = loadedBy('index.js');

  assert.deepEqual(loaded.filter((file) => /octopus2/.test(file.replace(/\\/g, '/'))), []);
  assert.ok(loaded.length > 50, `the old API's graph (${loaded.length} files)`);

  const sources = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'octopus2') { walk(full); } } else if (entry.name.endsWith('.ts')) { sources.push(full); }
  });
  walk(path.join(root, 'src'));
  walk(path.join(root, 'index.ts').replace('index.ts', 'src'));

  for (const file of [...sources, path.join(root, 'index.ts')]) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /octopus2/, path.relative(root, file));
  }
});

test('lib/octopus2 exports the new API', () => {
  const entry = require('../lib/octopus2.js');

  for (const name of newApi) { assert.ok(name in entry, name); }
  assert.equal(typeof entry.OFDevice.create, 'function');
  assert.ok(fs.existsSync(path.join(root, 'lib', 'octopus2.d.ts')));
});

test('the subpath is inside the published files', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.deepEqual(packageJson.files, ['lib/**/*']);
  assert.equal(packageJson.exports, undefined);
});
