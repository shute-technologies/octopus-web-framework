// octopus 1.8.0, round 2: isLinked is the engine's old check, the device-managed blend override, and OFSprite's public image API.
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../lib/index.js');
const { createFakeGL, makeGraphicDevice, makeAbstractShader } = require('./fake-webgl');

const { OFSprite, OFEnumBlendMode, OFEnumShaderDataTypes } = lib;

// ---- isLinked is the engine's old check (the program exists and LINK_STATUS), linkError the real log

test('isLinked asks the context for LINK_STATUS; linkError is null for a linked program', () => {
  const { shader, gl } = makeAbstractShader(lib, [['uMVP', OFEnumShaderDataTypes.ICamera]]);
  gl.calls.length = 0;

  assert.equal(shader.isLinked, true);
  assert.equal(shader.linkError, null);
  assert.ok(gl.callsTo('getProgramParameter').some((c) => c.args[1] === 'LINK_STATUS'));
});

test('a program that exists but did not link is not linked, and linkError is the program info log', () => {
  const { shader } = makeAbstractShader(lib, []);
  shader._shaderProgram = { shaders: [{ source: 'LINK_ERROR' }] };
  shader._lastBuildResult = null;

  assert.equal(shader.isLinked, false);
  assert.equal(shader.linkError, 'the program did not link');
});

test('no program: isLinked is false; a failed build\'s log is the linkError', () => {
  const { shader } = makeAbstractShader(lib, []);
  shader._shaderProgram = null;
  shader._lastBuildResult = { shaderProgram: null, hasErrors: true, errorMessage: '0:3: syntax error', failedStage: 'vertex' };

  assert.equal(shader.isLinked, false);
  assert.equal(shader.linkError, '0:3: syntax error');
});

test('a failed constructor build leaves OFShaderAbstract and OFBaseShader with no program, not linked, with the log', () => {
  const device = makeGraphicDevice(lib, createFakeGL());
  const failing = {
    graphicDevice: device,
    buildProgram: () => ({ shaderProgram: null, hasErrors: true, errorMessage: 'the vertex log', failedStage: 'vertex' }),
    instanceShader: () => null
  };
  device._renderCamera = {};

  const abstract = new lib.OFShaderAbstract(failing, {}, { attributeCount: 0, attributes: [], uniformCount: 0, uniforms: [] });
  class Plain extends lib.OFBaseShader { getShaderLocations() {} draw() {} }
  const base = new Plain(failing, {});

  for (const shader of [abstract, base]) {
    assert.equal(shader._shaderProgram, null);
    assert.equal(shader.isLinked, false);
    assert.equal(shader.linkError, 'the vertex log');
  }
});

// ---- the blend override

const additive = ['SRC_ALPHA', 'ONE', 'ONE', 'ONE_MINUS_SRC_ALPHA'];

test('setBlendOverride applies the factors through the cache, useBlendMode then changes no blend function, null clears it', () => {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);
  const factors = { srcRgb: 'ZERO', dstRgb: 'ONE', srcAlpha: 'ZERO', dstAlpha: 'ONE_MINUS_SRC_ALPHA' };

  device.setBlendOverride(factors);
  device.setBlendOverride({ ...factors });
  device.useBlendMode(OFEnumBlendMode.Additive);
  device.useBlendMode(OFEnumBlendMode.Alpha);

  assert.deepEqual(gl.callsTo('blendFuncSeparate').map((c) => c.args), [['ZERO', 'ONE', 'ZERO', 'ONE_MINUS_SRC_ALPHA']]);
  assert.equal(gl.callsTo('blendFunc').length, 0);
  // The premultiply uniform still follows the mode asked for.
  assert.equal(device.sharedUniforms.get('uPremultiplyAlpha'), 0);

  device.setBlendOverride(null);
  gl.calls.length = 0;
  device.useBlendMode(OFEnumBlendMode.Additive);

  assert.deepEqual(gl.callsTo('blendFuncSeparate').map((c) => c.args), [additive]);
});

test('resetStateCache clears an override', () => {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);
  device.setBlendOverride({ srcRgb: 'ZERO', dstRgb: 'ONE', srcAlpha: 'ZERO', dstAlpha: 'ONE' });

  device.resetStateCache();
  gl.calls.length = 0;
  device.useBlendMode(OFEnumBlendMode.Alpha);

  assert.deepEqual(gl.callsTo('blendFunc').map((c) => c.args), [['SRC_ALPHA', 'ONE_MINUS_SRC_ALPHA']]);
});

// weLightMapPass.applyShadowStep today: resetStateCache; Additive; the mask; raw blendFuncSeparate; then the draw's own
// useBlendMode(Additive) is skipped by the cache. With the override the engine produces the same GL calls.
const steps = {
  alpha: { mask: [false, false, false, true], factors: null },
  mask: { mask: [false, false, false, true], factors: ['ZERO', 'ONE', 'ZERO', 'ONE_MINUS_SRC_ALPHA'] },
  light: { mask: [true, true, true, false], factors: ['DST_ALPHA', 'ONE', 'ZERO', 'ONE'] }
};

function runStep(name, useOverride) {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);
  const { mask, factors } = steps[name];

  device.resetStateCache();
  device.useBlendMode(OFEnumBlendMode.Additive);
  device.useColorMask(...mask);
  if (factors && useOverride) {
    device.setBlendOverride({ srcRgb: factors[0], dstRgb: factors[1], srcAlpha: factors[2], dstAlpha: factors[3] });
  } else if (factors) {
    gl.blendFuncSeparate(...factors);
  }
  // What the batcher's draw does.
  device.useBlendMode(OFEnumBlendMode.Additive);
  // The 'done' step.
  if (useOverride) { device.setBlendOverride(null); }
  device.resetStateCache();
  device.useColorMask(true, true, true, true);

  return gl.calls.map((c) => [c.name, ...c.args].join(' '));
}

for (const name of Object.keys(steps)) {
  test(`the light map's '${name}' shadow step makes the same GL calls with the override as with raw blendFuncSeparate`, () => {
    assert.deepEqual(runStep(name, true), runStep(name, false));
  });
}

// ---- OFSprite

test('detachImage nulls the image, its texture and quad coordinates and zeroes the image rect, as the engine did', () => {
  const sprite = Object.create(OFSprite.prototype);
  Object.assign(sprite, {
    _imageContent: { isLoaded: true }, _imageHTML: {}, _imageGLTexture: {}, _quadTextCoords: {},
    _imageRect: { x: 3, y: 4, width: 5, height: 6, offsetX: 7, offsetY: 8 }
  });

  sprite.detachImage();

  assert.equal(sprite._imageContent, null);
  assert.equal(sprite._imageHTML, null);
  assert.equal(sprite._imageGLTexture, null);
  assert.equal(sprite._quadTextCoords, null);
  assert.equal(sprite.quadTextCoords, null);
  assert.deepEqual({ ...sprite._imageRect }, { x: 0, y: 0, width: 0, height: 0, offsetX: 7, offsetY: 8 });
  assert.doesNotThrow(() => Object.create(OFSprite.prototype).detachImage());
});

test('updateGLBufferData is public, and vboObject and quadTextCoords are readable', () => {
  const sprite = Object.create(OFSprite.prototype);
  sprite._vboObject = { vbo: 'v' };
  sprite._imageContent = { isLoaded: false };

  assert.equal(sprite.vboObject.vbo, 'v');
  assert.equal(sprite.quadTextCoords, undefined);
  assert.doesNotThrow(() => sprite.updateGLBufferData());
});
