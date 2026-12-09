// Octopus 2 (Doc/63 RD-40, RD-41): the package root exports the device API and what 1.x kept (colour, maths, enums, the
// console, audio, bitmap-font data); the old framework and graphic device are gone. lib/octopus2, 1.8's own entry for the
// device API, stays as an alias of the root.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const deviceApi = ['OFDevice', 'OFProgram', 'OFProgramError', 'OFBuffer', 'OFTexture', 'OFPipeline', 'OFQuadBatch', 'OFRenderTarget',
  'OFStateCacheV2', 'createDeviceCounters', 'attributeTypeBytes', 'attributeGLType', 'layoutId', 'offsetsOf'];
const kept = ['OFColor', 'OFVector2', 'OFVector3', 'OFMath', 'OFHoming2', 'OFEnumBlendMode', 'OFEnumKeyCode', 'OFEnumShaderDataTypes',
  'OFEnumTextAlign', 'OFConsole', 'OFAudioDevice', 'OFAudioNodeObject', 'OFAudioNodePooler', 'OFBitmapFontCharset', 'OFBitmapFontLoader'];
const removed = ['OFFramework', 'OFFrameworkFactory', 'OFSettings', 'OFRenderLoop', 'OFDeltaTimeCorrector', 'OFSceneManager', 'OFBaseScene',
  'OFGraphicDevice', 'OFGraphicDeviceManager', 'OFCanvasContextManager', 'OFContentManager', 'OFImageContent', 'OFSoundContent',
  'OFShaderAbstract', 'OFBaseShader', 'OFShaderFactory', 'OFShaderTexture', 'OFShaderPrimitive', 'OFShaderAnalizer', 'OFEnumShaderLiterals',
  'OFDefaultShaderSources', 'OFSprite', 'OFPolygonBatcher', 'OFOptSpriteBatcher', 'OFSpriteBatcher', 'OFPrimitiveGrid', 'OFPrimitiveQuad',
  'OFPrimitiveCircle', 'OFRenderCamera', 'OFViewport', 'OFRenderTargetPool', 'OFFullscreenPass', 'OFCBitmapTextfield2D', 'OFHTMLHelpers',
  'OFGLHelper', 'OFDeviceRenderTarget', 'OFVBOPooler', 'OFDeviceCapabilities', 'OFEnumCanvasContextType', 'SVec2', 'SVec3', 'SVec4'];

test('the package root exports the device API and what 1.x kept', () => {
  const lib = require('../lib/index.js');

  for (const name of [...deviceApi, ...kept]) { assert.ok(name in lib, name); }
  assert.equal(typeof lib.OFDevice.create, 'function');
});

test('the package root exports nothing of the removed API', () => {
  const lib = require('../lib/index.js');

  for (const name of removed) { assert.equal(name in lib, false, name); }
});

test('no source names a removed class, and nothing imports jQuery', () => {
  const sources = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full); } else if (entry.name.endsWith('.ts')) { sources.push(full); }
  });
  walk(path.join(root, 'src'));

  for (const file of [...sources, path.join(root, 'index.ts'), path.join(root, 'entry.ts')]) {
    const text = fs.readFileSync(file, 'utf8');

    for (const name of removed) { assert.doesNotMatch(text, new RegExp(`\b${name}\b`), `${path.relative(root, file)}: ${name}`); }
    assert.doesNotMatch(text, /jquery|\$\(/i, path.relative(root, file));
  }
});

test('lib/octopus2 is an alias of the root', () => {
  const alias = require('../lib/octopus2.js');
  const lib = require('../lib/index.js');

  for (const name of deviceApi) { assert.equal(alias[name], lib[name], name); }
  assert.ok(fs.existsSync(path.join(root, 'lib', 'octopus2.d.ts')));
});

test('the published files are lib/ only, with no exports map', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.deepEqual(packageJson.files, ['lib/**/*']);
  assert.equal(packageJson.exports, undefined);
});
