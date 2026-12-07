// P2.5 (Doc/53), octopus 1.8.0: public seams so a host stops reaching into private fields. Each seam has a contract test
// here, and the private fields it replaces keep working (a 1.7.3 host runs on 1.8).
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../lib/index.js');
const { createFakeGL, makeGraphicDevice, makeAbstractShader } = require('./fake-webgl');

const { OFSprite, OFOptSpriteBatcher, OFSpriteBatcher, OFPolygonBatcher, OFShaderFactory, OFFrameworkFactory,
  OFEnumBlendMode, OFEnumShaderDataTypes } = lib;

// A framework registered as current, with a device whose shader factory knows `shaders`; the constructors need one.
function withFramework(shaders, fn) {
  const saved = { frameworks: OFFrameworkFactory._frameworks, current: OFFrameworkFactory._currentFramework };
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);
  device._shaderFactory = { retrieveShader: (name) => shaders[name], graphicDevice: device };
  device._deviceOptimizationManager = {
    vboPooler: { getAvailableVBO: () => ({ vbo: 'vbo', activate() {}, deactivate() {} }) }
  };
  OFFrameworkFactory._frameworks = [{ frameworkIdentifier: 0, mainGraphicDevice: device }];
  OFFrameworkFactory._currentFramework = 0;

  try { return fn(device, gl); } finally {
    OFFrameworkFactory._frameworks = saved.frameworks;
    OFFrameworkFactory._currentFramework = saved.current;
  }
}

test('shader get/set on a drawable reads and writes what draw() uses, and accepts the engine swap-and-restore', () => {
  const sprite = Object.create(OFSprite.prototype);
  const first = { name: 'first' };
  const lit = { name: 'lit' };
  sprite._shader = first;

  assert.equal(sprite.shader, first);
  const previous = sprite.shader;
  sprite.shader = lit;

  assert.equal(sprite._shader, lit);
  assert.equal(sprite.shader, lit);
  sprite.shader = previous;
  assert.equal(sprite._shader, first);
});

test('shader get/set on OFOptSpriteBatcher and OFSpriteBatcher', () => {
  for (const Batcher of [OFOptSpriteBatcher, OFSpriteBatcher]) {
    const batcher = Object.create(Batcher.prototype);
    const shader = { name: 's' };
    batcher._shader = { name: 'default' };

    batcher.shader = shader;

    assert.equal(batcher._shader, shader, Batcher.name);
    assert.equal(batcher.shader, shader, Batcher.name);
  }
});

test('shader get/set on OFPolygonBatcher; null takes the default shader back, with no warning', () => {
  const defaultShader = { name: 'SpineShaderTexture' };
  const other = { name: 'other' };

  withFramework({ SpineShaderTexture: defaultShader }, () => {
    const batcher = new OFPolygonBatcher();
    assert.equal(batcher.shader, defaultShader);

    batcher.shader = other;
    assert.equal(batcher.shader, other);
    assert.equal(batcher._shader, other);

    batcher.shader = null;
    assert.equal(batcher.shader, defaultShader);
  });
});

test('OFPolygonBatcher({ shader, floatsPerVertex }) takes both; no options is the 1.7.3 batcher', () => {
  const defaultShader = { name: 'SpineShaderTexture' };
  const custom = { name: 'custom' };

  withFramework({ SpineShaderTexture: defaultShader }, () => {
    const plain = new OFPolygonBatcher();
    assert.equal(plain.shader, defaultShader);
    assert.equal(plain.floatsPerVertex, 8);

    const wide = new OFPolygonBatcher({ floatsPerVertex: 12, shader: custom });
    assert.equal(wide.shader, custom);
    assert.equal(wide.floatsPerVertex, 12);
  });
});

test('OFPolygonBatcher rebases pushPolygon by floatsPerVertex', () => {
  withFramework({ SpineShaderTexture: {} }, () => {
    const batcher = new OFPolygonBatcher({ floatsPerVertex: 4 });
    batcher.beginDraw();

    batcher.pushPolygon(new Array(16).fill(0), [0, 1, 2, 2, 1, 3]);
    batcher.pushPolygon(new Array(16).fill(0), [0, 1, 2, 2, 1, 3]);

    assert.deepEqual(batcher._indices, [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
    assert.equal(batcher._vertexCount, 32);
  });
});

test('pushQuads takes the quads\' width: runs, indices and counts as the engine wrote them into the private fields', () => {
  withFramework({ SpineShaderTexture: {} }, () => {
    const batcher = new OFPolygonBatcher({ floatsPerVertex: 12 });
    batcher.beginDraw();
    batcher.pushPolygon(new Array(24).fill(1), [0, 1, 2]);
    const quads = new Float32Array(12 * 4 * 2);

    batcher.pushQuads(quads, 2, 12);

    assert.deepEqual(batcher._quadRuns, [{ indexAt: 3, firstVertex: 2, quadCount: 2 }]);
    assert.equal(batcher._vertexCount, 24 + 96);
    assert.equal(batcher._indexCount, 3 + 12);
  });
});

test('pushQuads without a width is the 8-float Spine layout, whatever floatsPerVertex says (1.7.3 callers)', () => {
  withFramework({ SpineShaderTexture: {} }, () => {
    const batcher = new OFPolygonBatcher({ floatsPerVertex: 12 });
    batcher.beginDraw();

    batcher.pushQuads(new Float32Array(64), 2);

    assert.deepEqual(batcher._quadRuns, [{ indexAt: 0, firstVertex: 0, quadCount: 2 }]);
    assert.equal(batcher._vertexCount, 64);
  });
});

test('OFShaderFactory.getByKey finds a key only, never a display name', () => {
  const factory = Object.create(OFShaderFactory.prototype);
  const shader = { name: 'Display Name' };
  factory._shaderRepository = { 'uid-1': shader };

  assert.equal(factory.getByKey('uid-1'), shader);
  assert.equal(factory.getByKey('Display Name'), null);
  assert.equal(factory.getByKey('toString'), null);
  assert.equal(factory.getByKey('missing'), null);
});

test('isLinked and linkError: a linked shader, and one whose build failed', () => {
  const { shader } = makeAbstractShader(lib, [['uMVP', OFEnumShaderDataTypes.ICamera]]);

  assert.equal(shader.isLinked, true);
  assert.equal(shader.linkError, null);

  const failed = Object.create(shader);
  failed._shaderProgram = null;
  failed._lastBuildResult = { shaderProgram: null, hasErrors: true, errorMessage: '0:3: syntax error', failedStage: 'vertex' };

  assert.equal(failed.isLinked, false);
  assert.equal(failed.linkError, '0:3: syntax error');
});

test('vertexStride is the interleaved attribute size in bytes', () => {
  const { shader } = makeAbstractShader(lib, [], null, {
    attributes: [['aVertexPosition', OFEnumShaderDataTypes.Vector2], ['aVertexColor', OFEnumShaderDataTypes.Vector4], ['aTextureCoord', OFEnumShaderDataTypes.Vector2]]
  });

  assert.equal(shader.vertexStride, 32);
  assert.equal(shader.vertexStride, shader._attributeInterleavedDataSize);
});

test('useBlendFactors sets the explicit separate factors once and enables BLEND', () => {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);

  device.useBlendFactors('ZERO', 'ONE', 'ZERO', 'ONE_MINUS_SRC_ALPHA');
  device.useBlendFactors('ZERO', 'ONE', 'ZERO', 'ONE_MINUS_SRC_ALPHA');

  assert.deepEqual(gl.callsTo('enable').map((c) => c.args), [['BLEND']]);
  assert.deepEqual(gl.callsTo('blendFuncSeparate').map((c) => c.args), [['ZERO', 'ONE', 'ZERO', 'ONE_MINUS_SRC_ALPHA']]);

  device.useBlendFactors('DST_ALPHA', 'ONE', 'ZERO', 'ONE');
  assert.equal(gl.callsTo('blendFuncSeparate').length, 2);
});

test('useBlendMode after useBlendFactors sets its mode even when it is the mode set before the factors', () => {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);
  device.useBlendMode(OFEnumBlendMode.Additive);
  device.useBlendFactors('ZERO', 'ONE', 'ZERO', 'ONE');
  gl.calls.length = 0;

  device.useBlendMode(OFEnumBlendMode.Additive);

  assert.deepEqual(gl.callsTo('blendFuncSeparate').map((c) => c.args), [['SRC_ALPHA', 'ONE', 'ONE', 'ONE_MINUS_SRC_ALPHA']]);
});

test('useBlendFactors after useBlendMode is never skipped, and a repeat of the factors after a mode is set again', () => {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);
  device.useBlendFactors('ZERO', 'ONE', 'ZERO', 'ONE');
  device.useBlendMode(OFEnumBlendMode.Premultiplied);
  gl.calls.length = 0;

  device.useBlendFactors('ZERO', 'ONE', 'ZERO', 'ONE');

  assert.deepEqual(gl.callsTo('blendFuncSeparate').map((c) => c.args), [['ZERO', 'ONE', 'ZERO', 'ONE']]);
});

test('useColorMask goes through the cache; resetStateCache forgets it', () => {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);

  device.useColorMask(false, false, false, true);
  device.useColorMask(false, false, false, true);
  assert.deepEqual(gl.callsTo('colorMask').map((c) => c.args), [[false, false, false, true]]);

  device.useColorMask(true, true, true, true);
  assert.equal(gl.callsTo('colorMask').length, 2);

  device.resetStateCache();
  device.useColorMask(true, true, true, true);
  assert.equal(gl.callsTo('colorMask').length, 3);
});
