// F4 (Doc/53): what is published is built from the TypeScript sources and nothing else. allowJs used to compile any
// stray local .js under src/ into lib/, and lib/ was never cleaned, so a tarball packed locally differed from what
// CI publishes. CI installs exactly the lockfile. Dependabot watches the dependencies (Doc/53 P0.1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const packageJson = JSON.parse(read('package.json'));

/** `npm run x` in a script, replaced by script x, recursively. */
function expandScript(name) {
  return packageJson.scripts[name].replace(/npm run ([\w:-]+)/g, (_, inner) => expandScript(inner));
}

test('tsconfig compiles TypeScript only: allowJs is off and every input is a .ts file', () => {
  const configPath = path.join(root, 'tsconfig.json');
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(error, undefined);

  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root);

  assert.notEqual(parsed.options.allowJs, true);
  assert.deepEqual(parsed.fileNames.filter((f) => !f.endsWith('.ts')), []);
});

test('the clean script removes lib/', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'octopus-clean-'));

  try {
    fs.mkdirSync(path.join(dir, 'lib', 'stale'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'lib', 'stale', 'ofUtils.js'), '// no source');

    execSync(packageJson.scripts.clean, { cwd: dir, stdio: 'ignore' });

    assert.equal(fs.existsSync(path.join(dir, 'lib')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prepack cleans lib/ and then builds it', () => {
  assert.ok(packageJson.scripts.prepack, 'a prepack script (npm pack and npm publish run it)');

  const prepack = expandScript('prepack');
  const cleanAt = prepack.indexOf(packageJson.scripts.clean);

  assert.ok(cleanAt >= 0, `prepack runs the clean script: ${prepack}`);
  assert.ok(prepack.indexOf('tsc', cleanAt + packageJson.scripts.clean.length) > cleanAt, `then tsc: ${prepack}`);
});

test('CI installs with npm ci', () => {
  const workflow = read('.github/workflows/publish.yml');

  assert.match(workflow, /run: npm ci\s*$/m);
  assert.doesNotMatch(workflow, /run: npm install/);
});

test('Dependabot watches npm weekly (majors ignored) and the GitHub Actions monthly', () => {
  const dependabot = read('.github/dependabot.yml');

  assert.match(dependabot, /package-ecosystem: npm[\s\S]*?interval: weekly/);
  assert.match(dependabot, /version-update:semver-major/);
  assert.match(dependabot, /package-ecosystem: github-actions[\s\S]*?interval: monthly/);
});

test('package.json and the lockfile carry one version (2.0.0), and the repository is the shute-technologies one', () => {
  const lock = JSON.parse(read('package-lock.json'));

  assert.equal(lock.version, packageJson.version);
  assert.equal(lock.packages[''].version, packageJson.version);
  assert.equal(packageJson.repository.url, 'git+https://github.com/shute-technologies/octopus-web-framework.git');
});

test('octopus 2.0.0: a major release, the device API at the root and the old API gone (RD-40, RD-41)', () => {
  const lib = require('../lib/index.js');

  assert.equal(packageJson.version, '2.0.0');
  for (const name of ['OFDevice', 'OFProgram', 'OFProgramError', 'OFQuadBatch', 'OFBuffer', 'OFTexture', 'OFRenderTarget', 'OFPipeline']) {
    assert.equal(typeof lib[name], 'function', name);
  }
  for (const name of ['OFGraphicDevice', 'OFSprite', 'OFPolygonBatcher', 'OFShaderFactory', 'OFFramework']) {
    assert.equal(name in lib, false, name);
  }
});

test('the CHANGELOG has a 2.0.0 entry that names what was removed and what replaces it', () => {
  const changelog = read('CHANGELOG.md');

  assert.match(changelog, /## 2\.0\.0/);
  assert.match(changelog, /OFFramework/);
  assert.match(changelog, /OFDevice/);
});
