// Doc/42 "Compatibility rules" for octopus 1.8.0: with none of the new API used, the GL calls are the ones 1.7.3 made.
// The sequences below were recorded from the 1.7.3 build of the same code, before 1.8's changes, and pin it.
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../lib/index.js');
const { createFakeGL, makeGraphicDevice, makeAbstractShader } = require('./fake-webgl');

const { OFPolygonBatcher, OFEnumBlendMode, OFEnumShaderDataTypes } = lib;

const sequence = (gl) => gl.calls.map((c) => [c.name, ...c.args.map((a) => (typeof a === 'object' && a !== null ? JSON.stringify(a) : a))].join(' '));

// The device calls a host made with 1.7.3: modes, a repeat, a reset, a render target nested over a mode.
function deviceSequence() {
  const gl = createFakeGL();
  const device = makeGraphicDevice(lib, gl);

  for (const mode of [OFEnumBlendMode.Alpha, OFEnumBlendMode.Alpha, OFEnumBlendMode.Additive, OFEnumBlendMode.Multiply,
    OFEnumBlendMode.Screen, OFEnumBlendMode.Premultiplied, OFEnumBlendMode.Replace, OFEnumBlendMode.Alpha]) {
    device.useBlendMode(mode);
  }
  device.bindRenderTarget('fb', 64, 32);
  device.useBlendMode(OFEnumBlendMode.Alpha);
  device.useBlendMode(OFEnumBlendMode.Alpha);
  device.unbindRenderTarget('fb');
  device.useBlendMode(OFEnumBlendMode.Alpha);
  device.resetStateCache();
  device.useBlendMode(OFEnumBlendMode.Alpha);
  device.useShaderProgram('p1');
  device.useShaderProgram('p1');
  device.bindBuffer('ARRAY_BUFFER', 'a');
  device.bindBuffer('ARRAY_BUFFER', 'a');
  device.useVertexAttributes([0, 1, 2]);
  device.useVertexAttributes([0, 1]);

  return sequence(gl);
}

// A polygon batcher's frame with 1.7.3's calls: quads and a polygon, uploaded and drawn.
function batcherSequence() {
  const gl = createFakeGL({ aVertexPosition: 0, aVertexColor: 1, aTextureCoord: 2 });
  const graphicDevice = makeGraphicDevice(lib, gl);
  const { Vector2, Vector4, ICamera } = OFEnumShaderDataTypes;
  const { shader } = makeAbstractShader(lib, [['uMVP', ICamera]], null, {
    graphicDevice, attributes: [['aVertexPosition', Vector2], ['aVertexColor', Vector4], ['aTextureCoord', Vector2]]
  });
  const batcher = Object.create(OFPolygonBatcher.prototype);

  Object.assign(batcher, { _GL: gl, _graphicDevice: graphicDevice, _vBOObject: { vbo: 'vbo' }, _iBOObject: { vbo: 'ibo' }, _shader: shader });
  batcher.beginDraw();
  batcher.pushPolygon(new Array(32).fill(1), [0, 1, 2, 2, 1, 3]);
  batcher.pushQuads(new Float32Array(64), 2);
  gl.calls.length = 0;
  batcher.endDraw();
  batcher.draw({ hasCustomCamera: false });

  return sequence(gl);
}

test('the device\'s blend, program, buffer, render target and attribute calls are 1.7.3\'s', () => {
  assert.deepEqual(deviceSequence(), EXPECTED_DEVICE);
});

test('a polygon batcher\'s upload and draw make 1.7.3\'s calls', () => {
  assert.deepEqual(batcherSequence(), EXPECTED_BATCHER);
});

const EXPECTED_DEVICE = [
  "enable BLEND",
  "blendFunc SRC_ALPHA ONE_MINUS_SRC_ALPHA",
  "enable BLEND",
  "blendFuncSeparate SRC_ALPHA ONE ONE ONE_MINUS_SRC_ALPHA",
  "enable BLEND",
  "blendFuncSeparate DST_COLOR ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA",
  "enable BLEND",
  "blendFuncSeparate ONE ONE_MINUS_SRC_COLOR ONE ONE_MINUS_SRC_ALPHA",
  "enable BLEND",
  "blendFuncSeparate ONE ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA",
  "disable BLEND",
  "enable BLEND",
  "blendFunc SRC_ALPHA ONE_MINUS_SRC_ALPHA",
  "bindFramebuffer FRAMEBUFFER fb",
  "disable SCISSOR_TEST",
  "viewport 0 0 64 32",
  "enable BLEND",
  "blendFuncSeparate SRC_ALPHA ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA",
  "bindFramebuffer FRAMEBUFFER ",
  "viewport 0 0 0 0",
  "enable BLEND",
  "blendFunc SRC_ALPHA ONE_MINUS_SRC_ALPHA",
  "enable BLEND",
  "blendFunc SRC_ALPHA ONE_MINUS_SRC_ALPHA",
  "useProgram p1",
  "bindBuffer ARRAY_BUFFER a",
  "enableVertexAttribArray 0",
  "enableVertexAttribArray 1",
  "enableVertexAttribArray 2",
  "disableVertexAttribArray 2"
];
const EXPECTED_BATCHER = [
  "bindBuffer ARRAY_BUFFER vbo",
  "bufferData ARRAY_BUFFER [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] DYNAMIC_DRAW",
  "bindBuffer ELEMENT_ARRAY_BUFFER ibo",
  "bufferData ELEMENT_ARRAY_BUFFER [0,1,2,2,1,3,4,5,6,6,5,7,8,9,10,10,9,11] DYNAMIC_DRAW",
  "enable BLEND",
  "blendFunc SRC_ALPHA ONE_MINUS_SRC_ALPHA",
  "useProgram {\"program\":\"p\"}",
  "uniformMatrix4fv loc:uMVP false [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]",
  "enableVertexAttribArray 0",
  "enableVertexAttribArray 1",
  "enableVertexAttribArray 2",
  "vertexAttribPointer 0 2 FLOAT false 32 0",
  "vertexAttribPointer 1 4 FLOAT false 32 8",
  "vertexAttribPointer 2 2 FLOAT false 32 24",
  "drawElements TRIANGLES 18 UNSIGNED_SHORT 0"
];
