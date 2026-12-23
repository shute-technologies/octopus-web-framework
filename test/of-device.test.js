// octopus 2's OFDevice (Doc/63 RD-36 to RD-39, RD-42, RD-44), the package's GPU layer. It runs against the
// fake WebGL2 context of test/fake-webgl.js, which records every call and reports the state a draw leaves.
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../lib/index.js');
const { createFakeGL2, createFakeCanvas } = require('./fake-webgl');

const { OFDevice, OFProgram, OFProgramError, OFTexture, OFEnumBlendMode } = lib;

const names = (gl, name) => gl.callsTo(name).map((c) => c.args);

const layout = {
  attributes: [
    { name: 'aPosition', size: 2, type: 'float', normalized: false },
    { name: 'aColor', size: 4, type: 'ubyte', normalized: true }
  ],
  stride: 12
};

// A device on a fake context whose one program reads aPosition and aColor and declares a few uniforms.
function setup(options = {}) {
  const gl = createFakeGL2({ aPosition: 0, aColor: 1 });
  gl.reflection = {
    attributes: [
      { name: 'aPosition', type: 'FLOAT_VEC2', size: 1 },
      { name: 'aColor', type: 'FLOAT_VEC4', size: 1 },
      { name: 'gl_InstanceID', type: 'INT', size: 1 }
    ],
    uniforms: [
      { name: 'uMVP', type: 'FLOAT_MAT4', size: 1 },
      { name: 'uTexture', type: 'SAMPLER_2D', size: 1 },
      { name: 'uMask', type: 'SAMPLER_2D', size: 1 },
      { name: 'draw', type: 'FLOAT', size: 1 },
      { name: 'uLights[0]', type: 'FLOAT_VEC4', size: 4 }
    ]
  };
  const canvas = createFakeCanvas(gl);
  const device = OFDevice.create(canvas, options);
  const program = device.createProgram('void main() {}', 'void main() {}');
  const vertexBuffer = device.createBuffer('vertex', 'dynamic', 96);
  const indexBuffer = device.createBuffer('index', 'static', 12);

  assert.ok(program instanceof OFProgram, 'the fixture program builds');

  return { gl, canvas, device, program, vertexBuffer, indexBuffer };
}

const call = (s, extra = {}) => ({ program: s.program, vertexBuffer: s.vertexBuffer, layout, count: 6, ...extra });

// ---- create, caps, the drawing buffer (RD-42, RD-44)

test('create asks for a WebGL2 context whose drawing buffer is not preserved, and probes the caps', () => {
  const gl = createFakeGL2();
  gl.extensions.EXT_color_buffer_float = {};
  const canvas = createFakeCanvas(gl);

  const device = OFDevice.create(canvas);

  assert.equal(canvas.requests.length, 1);
  assert.equal(canvas.requests[0].type, 'webgl2');
  assert.equal(canvas.requests[0].attributes.preserveDrawingBuffer, false);
  assert.equal(canvas.requests[0].attributes.alpha, false);
  assert.deepEqual({ ...device.caps }, { maxTextureUnits: 16, maxTextureSize: 4096, maxVertexAttribs: 16, halfFloatTargets: true });
});

test('preserveDrawingBuffer is true only when the options say so', () => {
  const canvas = createFakeCanvas(createFakeGL2());

  OFDevice.create(canvas, { preserveDrawingBuffer: true, alpha: true, antialias: false, desynchronized: true });

  assert.equal(canvas.requests[0].attributes.desynchronized, true);
  assert.equal(canvas.requests[0].attributes.preserveDrawingBuffer, true);
  assert.equal(canvas.requests[0].attributes.alpha, true);
  assert.equal(canvas.requests[0].attributes.antialias, false);
});

test('create throws, saying so, when the canvas has no WebGL2', () => {
  const canvas = { getContext: () => null, addEventListener() {} };

  assert.throws(() => OFDevice.create(canvas), /WebGL 2 is not available/);
});

// ---- the state cache (RD-36)

test('two draws with the same program, pipeline and buffers set each of them once', () => {
  const s = setup();
  const pipeline = s.device.pipeline({ blend: OFEnumBlendMode.Additive });
  s.gl.calls.length = 0;
  s.device.counters.reset();

  s.device.draw(call(s, { pipeline }));
  s.device.draw(call(s, { pipeline }));

  assert.equal(s.gl.callsTo('useProgram').length, 1);
  assert.equal(s.gl.callsTo('bindVertexArray').length, 1);
  assert.deepEqual(names(s.gl, 'enable'), [['BLEND']]);
  assert.deepEqual(names(s.gl, 'blendFuncSeparate'), [['SRC_ALPHA', 'ONE', 'ONE', 'ONE_MINUS_SRC_ALPHA']]);
  assert.equal(s.gl.callsTo('drawArrays').length, 2);
  assert.equal(s.device.counters.draws, 2);
});

test('a pipeline that differs in one part sets that part only', () => {
  const s = setup();
  s.device.draw(call(s, { pipeline: s.device.pipeline({ blend: OFEnumBlendMode.Alpha }) }));
  s.gl.calls.length = 0;

  s.device.draw(call(s, { pipeline: s.device.pipeline({ blend: OFEnumBlendMode.Alpha, colorMask: [false, false, false, true] }) }));
  s.device.draw(call(s, { pipeline: s.device.pipeline({ blend: OFEnumBlendMode.Alpha, colorMask: [false, false, false, true], scissor: { x: 1, y: 2, width: 3, height: 4 } }) }));

  assert.deepEqual(names(s.gl, 'colorMask'), [[false, false, false, true]]);
  assert.deepEqual(names(s.gl, 'enable'), [['SCISSOR_TEST']]);
  assert.deepEqual(names(s.gl, 'scissor'), [[1, 2, 3, 4]]);
  assert.equal(s.gl.callsTo('blendFuncSeparate').length, 0);
});

test('a blend mode and explicit factors resolve to the old modes\' factors, Alpha in its separate form', () => {
  const s = setup();

  assert.deepEqual({ ...s.device.pipeline({ blend: OFEnumBlendMode.Alpha }).blend }, { srcRgb: 'SRC_ALPHA', dstRgb: 'ONE_MINUS_SRC_ALPHA', srcAlpha: 'ONE', dstAlpha: 'ONE_MINUS_SRC_ALPHA' });
  assert.deepEqual({ ...s.device.pipeline({ blend: OFEnumBlendMode.Screen }).blend }, { srcRgb: 'ONE', dstRgb: 'ONE_MINUS_SRC_COLOR', srcAlpha: 'ONE', dstAlpha: 'ONE_MINUS_SRC_ALPHA' });
  assert.equal(s.device.pipeline({ blend: OFEnumBlendMode.Replace }).blendEnabled, false);
  assert.equal(s.device.pipeline({}).blendEnabled, false);

  const custom = s.device.pipeline({ blend: { srcRgb: 'ZERO', dstRgb: 'ONE', srcAlpha: 'ZERO', dstAlpha: 'ONE_MINUS_SRC_ALPHA' } });
  assert.equal(custom.blendEnabled, true);
  assert.equal(custom.blend.dstAlpha, 'ONE_MINUS_SRC_ALPHA');
});

test('a pipeline without blending disables BLEND once, and blending again re-enables without resending equal factors', () => {
  const s = setup();
  const alpha = s.device.pipeline({ blend: OFEnumBlendMode.Alpha });
  const off = s.device.pipeline({});
  s.device.draw(call(s, { pipeline: alpha }));
  s.gl.calls.length = 0;

  s.device.draw(call(s, { pipeline: off }));
  s.device.draw(call(s, { pipeline: alpha }));

  assert.deepEqual(names(s.gl, 'disable'), [['BLEND']]);
  assert.deepEqual(names(s.gl, 'enable'), [['BLEND']]);
  assert.equal(s.gl.callsTo('blendFuncSeparate').length, 0);
});

test('a target bind changes the framebuffer and the viewport and invalidates nothing else', () => {
  const s = setup();
  const target = s.device.createTarget(64, 32);
  const pipeline = s.device.pipeline({ blend: OFEnumBlendMode.Alpha });
  s.device.draw(call(s, { pipeline }));
  s.gl.calls.length = 0;
  s.device.counters.reset();

  s.device.beginTarget(target);
  s.device.draw(call(s, { pipeline }));
  s.device.endTarget();
  s.device.draw(call(s, { pipeline }));

  assert.equal(s.gl.callsTo('useProgram').length, 0);
  assert.equal(s.gl.callsTo('bindVertexArray').length, 0);
  assert.equal(s.gl.callsTo('blendFuncSeparate').length, 0);
  assert.deepEqual(names(s.gl, 'bindFramebuffer').map((a) => a[1] === null || a[1] === undefined ? 'canvas' : 'target'), ['target', 'canvas']);
  assert.deepEqual(names(s.gl, 'viewport'), [[0, 0, 64, 32], [0, 0, 300, 150]]);
  assert.equal(s.device.counters.targetPasses, 1);
});

test('endTarget with no target open does nothing; targets nest', () => {
  const s = setup();
  const outer = s.device.createTarget(64, 32);
  const inner = s.device.createTarget(16, 16);
  s.device.endTarget();
  s.gl.calls.length = 0;

  s.device.beginTarget(outer);
  s.device.beginTarget(inner);
  s.device.endTarget();
  s.device.endTarget();

  assert.deepEqual(names(s.gl, 'viewport'), [[0, 0, 64, 32], [0, 0, 16, 16], [0, 0, 64, 32], [0, 0, 300, 150]]);
});

test('invalidateState makes the next draw set the program, vertex array and pipeline again', () => {
  const s = setup();
  const pipeline = s.device.pipeline({ blend: OFEnumBlendMode.Alpha });
  s.device.draw(call(s, { pipeline }));
  s.gl.calls.length = 0;

  s.device.invalidateState();
  s.device.draw(call(s, { pipeline }));

  assert.equal(s.gl.callsTo('useProgram').length, 1);
  assert.equal(s.gl.callsTo('bindVertexArray').length, 1);
  assert.equal(s.gl.callsTo('blendFuncSeparate').length, 1);
});

test('textures bind on a unit each, once; their samplers take the unit, once', () => {
  const s = setup();
  const a = s.device.createTexture({ width: 1, height: 1 });
  const b = s.device.createTexture({ width: 1, height: 1 });
  s.device.draw(call(s));
  s.gl.calls.length = 0;
  const textures = { uTexture: a, uMask: b };

  s.device.draw(call(s, { textures }));
  s.device.draw(call(s, { textures }));

  // Unit 0 is active from the textures' creation; the second draw finds both units as they were and calls nothing.
  assert.deepEqual(names(s.gl, 'activeTexture'), [['TEXTURE1']]);
  assert.equal(s.gl.callsTo('bindTexture').length, 2);
  assert.deepEqual(names(s.gl, 'uniform1i'), [['loc:uTexture', 0], ['loc:uMask', 1]]);
});

test('a render target is sampled through its texture', () => {
  const s = setup();
  const target = s.device.createTarget(8, 8);
  s.device.createTexture({ width: 1, height: 1 });
  s.gl.calls.length = 0;

  s.device.draw(call(s, { textures: { uTexture: target } }));

  assert.equal(s.gl.callsTo('bindTexture')[0].args[1], target.texture.handle);
});

test('uniforms are sent when they change, by type, and a name the program lacks is ignored', () => {
  const s = setup();
  const matrix = new Float32Array(16);
  s.gl.calls.length = 0;

  s.device.draw(call(s, { uniforms: { uMVP: matrix, draw: 2, uLights: new Float32Array(16), uMissing: 1 } }));
  s.device.draw(call(s, { uniforms: { uMVP: matrix, draw: 2 } }));
  s.device.draw(call(s, { uniforms: { draw: 3 } }));

  assert.equal(s.gl.callsTo('uniformMatrix4fv').length, 1);
  assert.deepEqual(names(s.gl, 'uniform1f'), [['loc:draw', 2], ['loc:draw', 3]]);
  assert.equal(s.gl.callsTo('uniform4fv').length, 1);
  assert.equal(s.gl.callsTo('uniform4fv')[0].args[0], 'loc:uLights[0]');
});

test('the development flag throws when the cache and the context differ after a draw, and off it asks the context nothing', () => {
  const checked = setup({ validateState: true });
  checked.device.draw(call(checked));

  checked.gl.bindings.CURRENT_PROGRAM = 'a program somebody else set';

  assert.throws(() => checked.device.draw(call(checked)), /state cache differs.*program/);

  const unchecked = setup();
  unchecked.gl.calls.length = 0;
  unchecked.device.draw(call(unchecked));
  unchecked.gl.bindings.CURRENT_PROGRAM = 'another';
  unchecked.device.draw(call(unchecked));

  assert.equal(unchecked.gl.callsTo('getParameter').length, 0);
});

test('the development flag passes a correct run: pipeline, target, textures and uniforms', () => {
  const s = setup({ validateState: true });
  const target = s.device.createTarget(64, 32);
  const texture = s.device.createTexture({ width: 1, height: 1 });
  const pipeline = s.device.pipeline({
    blend: OFEnumBlendMode.Additive, colorMask: [true, true, false, true], scissor: { x: 0, y: 0, width: 10, height: 10 }
  });

  assert.doesNotThrow(() => {
    s.device.beginTarget(target);
    s.device.draw(call(s, { pipeline, textures: { uTexture: texture }, uniforms: { draw: 1 } }));
    s.device.endTarget();
    s.device.draw(call(s, { pipeline: s.device.pipeline({}), textures: { uTexture: texture } }));
  });
});

// ---- programs (RD-37)

test('a program reflects its attributes and uniforms into maps, with locations from the context', () => {
  const s = setup();

  assert.deepEqual([...s.program.attributes.keys()], ['aPosition', 'aColor']);
  assert.equal(s.program.attributes.get('aColor').location, 1);
  assert.deepEqual([...s.program.uniforms.keys()], ['uMVP', 'uTexture', 'uMask', 'draw', 'uLights']);
  assert.equal(s.program.uniforms.get('uLights').location, 'loc:uLights[0]');
  assert.equal(s.program.uniforms.get('uLights').size, 4);
});

test('a uniform named like a method is a map key and breaks nothing', () => {
  const s = setup();

  assert.equal(typeof s.program.setUniform, 'function');
  assert.equal(typeof s.program.dispose, 'function');
  assert.equal(s.program.draw, undefined);
  assert.ok(s.program.uniforms.has('draw'));
});

test('the shader objects are deleted after linking', () => {
  const s = setup();
  const created = s.gl.callsTo('createShader').length;

  assert.equal(created, 2);
  assert.equal(s.gl.callsTo('deleteShader').length, 2);
  assert.equal(s.gl.callsTo('createProgram').length, 1);
});

test('a vertex stage error comes back as an OFProgramError with its line and message, and nothing leaks', () => {
  const s = setup();
  s.gl.shaderInfoLog = () => "ERROR: 0:12: 'foo' : undeclared identifier\nERROR: 0:13: second";
  s.gl.calls.length = 0;

  const result = s.device.createProgram('COMPILE_ERROR vertex', 'void main() {}');

  assert.ok(result instanceof OFProgramError);
  assert.equal(result.stage, 'vertex');
  assert.equal(result.line, 12);
  assert.equal(result.message, "'foo' : undeclared identifier");
  assert.match(result.log, /second/);
  assert.equal(s.gl.callsTo('createShader').length, s.gl.callsTo('deleteShader').length);
  assert.equal(s.gl.callsTo('createProgram').length, 0);
});

test('a fragment stage error names the fragment stage; with both failing, the vertex stage is the error', () => {
  const s = setup();

  const fragment = s.device.createProgram('void main() {}', 'COMPILE_ERROR');
  const both = s.device.createProgram('COMPILE_ERROR', 'COMPILE_ERROR');

  assert.equal(fragment.stage, 'fragment');
  assert.equal(fragment.line, null);
  assert.equal(both.stage, 'vertex');
});

test('a link error deletes the program and every shader, and says link', () => {
  const s = setup();
  s.gl.programInfoLog = 'ERROR: varying mismatch';
  s.gl.calls.length = 0;

  const result = s.device.createProgram('LINK_ERROR', 'void main() {}');

  assert.ok(result instanceof OFProgramError);
  assert.equal(result.stage, 'link');
  assert.equal(result.message, 'ERROR: varying mismatch');
  assert.equal(s.gl.callsTo('deleteProgram').length, 1);
  assert.equal(s.gl.callsTo('deleteShader').length, 2);
});

test('the error of another driver\'s log format still has a line', () => {
  const s = setup();
  s.gl.shaderInfoLog = () => '0(7) : error C1008: undefined variable "x"';

  const result = s.device.createProgram('COMPILE_ERROR', 'void main() {}');

  assert.equal(result.line, 7);
  assert.equal(result.message, 'undefined variable "x"');
});

test('disposing a program deletes it and its vertex arrays once, and forgets it as the current program', () => {
  const s = setup();
  s.device.draw(call(s));
  s.gl.calls.length = 0;

  s.program.dispose();
  s.program.dispose();

  assert.equal(s.gl.callsTo('deleteProgram').length, 1);
  assert.equal(s.gl.callsTo('deleteVertexArray').length, 1);
  assert.throws(() => s.device.draw(call(s)), /disposed/);
});

// ---- textures (RD-38)

test('a texture takes explicit parameters and leaves the pixel store as it found it', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.createTexture({ width: 2, height: 2, data: new Uint8Array(16) }, { filter: 'nearest', wrap: 'repeat', mipmaps: true, premultiply: true, flipY: true });

  assert.deepEqual(names(s.gl, 'pixelStorei'), [
    ['UNPACK_FLIP_Y_WEBGL', true], ['UNPACK_PREMULTIPLY_ALPHA_WEBGL', true],
    ['UNPACK_FLIP_Y_WEBGL', false], ['UNPACK_PREMULTIPLY_ALPHA_WEBGL', false]
  ]);
  assert.deepEqual(names(s.gl, 'texParameteri'), [
    ['TEXTURE_2D', 'TEXTURE_MIN_FILTER', 'NEAREST_MIPMAP_NEAREST'], ['TEXTURE_2D', 'TEXTURE_MAG_FILTER', 'NEAREST'],
    ['TEXTURE_2D', 'TEXTURE_WRAP_S', 'REPEAT'], ['TEXTURE_2D', 'TEXTURE_WRAP_T', 'REPEAT']
  ]);
  assert.equal(s.gl.callsTo('generateMipmap').length, 1);
  assert.equal(s.gl.bindings.UNPACK_FLIP_Y_WEBGL, false);
  assert.equal(s.gl.bindings.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
});

test('premultiply and flipY are false by default (P8): the upload touches no pixel store', () => {
  const s = setup();
  s.gl.calls.length = 0;

  const texture = s.device.createTexture({ width: 4, height: 2, data: null });

  assert.equal(s.gl.callsTo('pixelStorei').length, 0);
  assert.deepEqual(names(s.gl, 'texParameteri').map((a) => a[2]), ['LINEAR', 'LINEAR', 'CLAMP_TO_EDGE', 'CLAMP_TO_EDGE']);
  assert.equal(s.gl.callsTo('generateMipmap').length, 0);
  assert.deepEqual([texture.width, texture.height], [4, 2]);
});

test('an image source uploads with the source overload; its size is the image\'s', () => {
  const s = setup();
  s.gl.calls.length = 0;
  const image = { naturalWidth: 32, naturalHeight: 16, width: 0, height: 0 };

  const texture = s.device.createTexture(image, { wrap: 'mirror' });

  assert.equal(s.gl.callsTo('texImage2D')[0].args.length, 6);
  assert.equal(s.gl.callsTo('texImage2D')[0].args[5], image);
  assert.deepEqual([texture.width, texture.height], [32, 16]);
  assert.equal(names(s.gl, 'texParameteri')[2][2], 'MIRRORED_REPEAT');
});

test('a texture is deleted once on dispose and forgotten by the cache', () => {
  const s = setup();
  const texture = s.device.createTexture({ width: 1, height: 1, data: null });

  texture.dispose();
  texture.dispose();

  assert.equal(s.gl.callsTo('deleteTexture').length, 1);
  assert.ok(texture instanceof OFTexture);
});

// ---- render targets

test('half-float targets fall back to rgba8 where the context cannot render to them', () => {
  const fallback = setup();
  const supported = setup();
  supported.gl.extensions.EXT_color_buffer_half_float = {};
  const device = OFDevice.create(createFakeCanvas(supported.gl));

  assert.equal(fallback.device.createTarget(4, 4, 'half-float').format, 'rgba8');
  assert.equal(device.createTarget(4, 4, 'half-float').format, 'half-float');
  assert.equal(supported.gl.callsTo('texImage2D').pop().args[2], 'RGBA16F');
});

test('an incomplete framebuffer throws and deletes what it made', () => {
  const s = setup();
  s.gl.framebufferStatus = 'FRAMEBUFFER_INCOMPLETE_ATTACHMENT';
  s.gl.calls.length = 0;

  assert.throws(() => s.device.createTarget(4, 4), /not complete/);
  assert.equal(s.gl.callsTo('deleteFramebuffer').length, 1);
  assert.equal(s.gl.callsTo('deleteTexture').length, 1);
});

test('creating a target leaves the framebuffer binding as it was', () => {
  const s = setup();
  const first = s.device.createTarget(4, 4);
  s.device.beginTarget(first);
  s.gl.calls.length = 0;

  const second = s.device.createTarget(8, 8);

  assert.equal(s.gl.bindings.FRAMEBUFFER_BINDING, first.framebuffer);
  assert.notEqual(second.framebuffer, first.framebuffer);
});

// ---- buffers and vertex layouts (RD-39)

test('a vertex array sets each attribute pointer from the layout\'s order, types and offsets, once per layout and buffers', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.draw(call(s));
  s.device.draw(call(s));

  assert.equal(s.gl.callsTo('createVertexArray').length, 1);
  assert.deepEqual(names(s.gl, 'vertexAttribPointer'), [[0, 2, 'FLOAT', false, 12, 0], [1, 4, 'UNSIGNED_BYTE', true, 12, 8]]);
  assert.deepEqual(names(s.gl, 'enableVertexAttribArray'), [[0], [1]]);
});

test('another layout object, or another buffer, makes another vertex array', () => {
  const s = setup();
  const other = { attributes: layout.attributes, stride: 12 };
  s.device.draw(call(s));
  s.gl.calls.length = 0;

  s.device.draw(call(s, { layout: other }));
  s.device.draw(call(s, { vertexBuffer: s.device.createBuffer('vertex', 'dynamic', 96) }));

  assert.equal(s.gl.callsTo('createVertexArray').length, 2);
});

test('an attribute the program does not read is skipped; a layout whose attributes overrun the stride throws', () => {
  const s = setup();
  const wide = { attributes: [...layout.attributes, { name: 'aUnused', size: 2, type: 'float', normalized: false }], stride: 20 };
  s.gl.calls.length = 0;

  s.device.draw(call(s, { layout: wide }));

  assert.equal(s.gl.callsTo('vertexAttribPointer').length, 2);
  assert.throws(() => s.device.draw(call(s, { layout: { attributes: layout.attributes, stride: 4 } })), RangeError);
});

test('an indexed draw binds the index buffer inside the vertex array and draws from an offset', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.draw(call(s, { indexBuffer: s.indexBuffer, first: 3, count: 3 }));
  s.device.draw(call(s, { indexBuffer: s.indexBuffer, indexType: 'uint32', first: 2, count: 3 }));

  assert.deepEqual(names(s.gl, 'drawElements'), [['TRIANGLES', 3, 'UNSIGNED_SHORT', 6], ['TRIANGLES', 3, 'UNSIGNED_INT', 8]]);
  // Both draws share one vertex array: the index type is not part of it.
  assert.equal(s.gl.callsTo('createVertexArray').length, 1);
  assert.equal(names(s.gl, 'bindBuffer').filter((a) => a[0] === 'ELEMENT_ARRAY_BUFFER').length, 1);
});

test('disposing a buffer deletes it and the vertex arrays that name it', () => {
  const s = setup();
  s.device.draw(call(s));
  s.gl.calls.length = 0;

  s.vertexBuffer.dispose();

  assert.equal(s.gl.callsTo('deleteBuffer').length, 1);
  assert.equal(s.gl.callsTo('deleteVertexArray').length, 1);
  assert.equal(s.program.vertexArrays.size, 0);
});

test('a buffer writes within its size and grows by at least doubling, discarding its contents', () => {
  const s = setup();
  const buffer = s.device.createBuffer('vertex', 'dynamic', 16);
  s.gl.calls.length = 0;

  buffer.write(new Float32Array(4));
  assert.throws(() => buffer.write(new Float32Array(5)), RangeError);
  buffer.grow(20);

  assert.equal(buffer.byteLength, 32);
  assert.deepEqual(names(s.gl, 'bufferData'), [['ARRAY_BUFFER', 32, 'DYNAMIC_DRAW']]);
  assert.equal(s.gl.callsTo('bufferSubData').length, 1);
});

test('an index buffer uploads with no vertex array bound', () => {
  const s = setup();
  s.device.draw(call(s, { indexBuffer: s.indexBuffer }));
  s.gl.calls.length = 0;

  s.indexBuffer.write(new Uint16Array(6));

  // The default vertex array already holds this index buffer (the cache knows), so the bind is skipped, not the unbind.
  assert.deepEqual(s.gl.calls.map((c) => c.name).slice(0, 2), ['bindVertexArray', 'bufferSubData']);
  assert.equal(s.gl.calls[0].args[0], null);
});

// ---- OFQuadBatch

const quadLayout = { attributes: [{ name: 'aPosition', size: 2, type: 'float', normalized: false }, { name: 'aColor', size: 2, type: 'float', normalized: false }], stride: 16 };

test('a quad batch draws its quads with the shared quad index buffer, six indices a quad', () => {
  const s = setup();
  const batch = new lib.OFQuadBatch(s.device, quadLayout);
  batch.begin();
  s.gl.calls.length = 0;

  assert.equal(batch.pushQuads(new Float32Array(32), 2), 2);
  batch.draw({ program: s.program });

  assert.deepEqual(names(s.gl, 'drawElements'), [['TRIANGLES', 12, 'UNSIGNED_SHORT', 0]]);
  assert.equal(batch.floatsPerVertex, 4);
  assert.equal(s.device.quadIndexBuffer(), s.device.quadIndexBuffer());
  assert.equal(s.device.quadIndexBuffer().byteLength, 16384 * 6 * 2);
  const indices = s.gl.callsTo('bufferSubData').find((c) => c.args[0] === 'ELEMENT_ARRAY_BUFFER');
  assert.deepEqual(Array.from(indices.args[2].slice(0, 12)), [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
});

test('a quad batch grows its arrays and its GPU buffer as quads are added', () => {
  const s = setup();
  const batch = new lib.OFQuadBatch(s.device, quadLayout, 2);
  batch.begin();
  s.gl.calls.length = 0;

  batch.pushQuads(new Float32Array(16 * 10), 10);
  batch.upload();

  assert.equal(batch.quadCount, 10);
  const grow = s.gl.callsTo('bufferData').pop();
  assert.ok(grow.args[1] >= 10 * 16 * 4);
});

test('a quad batch refuses more quads than 16-bit indices reach, and says how many it took', () => {
  const s = setup();
  const batch = new lib.OFQuadBatch(s.device, quadLayout);
  const max = lib.OFQuadBatch.maxQuads;
  batch.begin();

  assert.equal(max, 16384);
  assert.equal(batch.pushQuads(new Float32Array(16 * (max - 1)), max - 1), max - 1);
  assert.equal(batch.pushQuads(new Float32Array(16 * 5), 5), 1);
  assert.equal(batch.isFull, true);
  assert.equal(batch.pushQuads(new Float32Array(16), 1), 0);
  assert.equal(batch.quadCount, max);
  batch.begin();
  assert.equal(batch.quadCount, 0);
});

test('a quad batch takes only the quads its data holds, and rejects a layout that is not whole floats', () => {
  const s = setup();
  const batch = new lib.OFQuadBatch(s.device, quadLayout);
  batch.begin();

  assert.equal(batch.pushQuads(new Float32Array(16 * 2 + 7), 5), 2);
  assert.throws(() => new lib.OFQuadBatch(s.device, layout), RangeError);
  s.gl.calls.length = 0;
  batch.begin();
  batch.draw({ program: s.program });
  assert.equal(s.gl.callsTo('drawElements').length, 0);
});

// ---- readPixels, frame end, lost and restored (RD-44, RD-35)

test('readPixels reads RGBA bytes into the array, and refuses one that is too small', () => {
  const s = setup();
  const out = new Uint8Array(2 * 2 * 4);
  s.gl.calls.length = 0;

  s.device.readPixels(1, 2, 2, 2, out);

  assert.deepEqual(names(s.gl, 'readPixels'), [[1, 2, 2, 2, 'RGBA', 'UNSIGNED_BYTE', out]]);
  assert.throws(() => s.device.readPixels(0, 0, 2, 2, new Uint8Array(4)), RangeError);
});

test('flush() sends the queued commands on (gl.flush), and does nothing while the context is lost (2.1.0)', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.flush();

  assert.equal(s.gl.callsTo('flush').length, 1);
  assert.equal(s.gl.callsTo('readPixels').length, 0);

  s.canvas.listeners.webglcontextlost({ preventDefault() {} });
  s.gl.calls.length = 0;
  s.device.flush();
  assert.equal(s.gl.callsTo('flush').length, 0);
});

test('onFrameEnd listeners run in order when the host ends the frame, until disposed; one that throws does not stop the rest', () => {
  const s = setup();
  const log = [];
  const first = s.device.onFrameEnd(() => log.push('first'));
  s.device.onFrameEnd(() => { log.push('second'); throw new Error('boom'); });
  s.device.onFrameEnd(() => log.push('third'));

  assert.throws(() => s.device.endFrame(), /boom/);
  first.dispose();
  assert.throws(() => s.device.endFrame(), /boom/);

  assert.deepEqual(log, ['first', 'second', 'third', 'second', 'third']);
});

test('a lost context stops draws and raises lost; restored forgets the cache and raises restored', () => {
  const s = setup();
  const log = [];
  s.device.on('lost', () => log.push('lost'));
  const restored = s.device.on('restored', () => log.push('restored'));
  s.device.draw(call(s));
  let prevented = false;

  s.canvas.listeners.webglcontextlost({ preventDefault() { prevented = true; } });
  s.gl.calls.length = 0;
  s.device.draw(call(s));

  assert.equal(prevented, true);
  assert.equal(s.device.isLost, true);
  assert.equal(s.gl.callsTo('drawArrays').length, 0);

  s.canvas.listeners.webglcontextrestored();
  s.device.draw(call(s));

  assert.equal(s.device.isLost, false);
  assert.equal(s.gl.callsTo('useProgram').length, 1);
  assert.deepEqual(log, ['lost', 'restored']);

  restored.dispose();
  s.canvas.listeners.webglcontextrestored();
  assert.deepEqual(log, ['lost', 'restored']);
});

test('2.0.1: a restored context gets its colour-buffer extensions again, before the restored listeners run', () => {
  const s = setup();
  const asked = [];
  s.device.on('restored', () => asked.push(s.gl.callsTo('getExtension').map((c) => c.args[0])));
  s.canvas.listeners.webglcontextlost({ preventDefault() {} });
  s.gl.calls.length = 0;

  s.canvas.listeners.webglcontextrestored();

  assert.deepEqual(asked, [['EXT_color_buffer_half_float', 'EXT_color_buffer_float']]);
});

test('2.0.1: the quad index buffer made while lost is made again after the restore', () => {
  const s = setup();
  s.canvas.listeners.webglcontextlost({ preventDefault() {} });
  const whileLost = s.device.quadIndexBuffer();

  s.canvas.listeners.webglcontextrestored();

  assert.notEqual(s.device.quadIndexBuffer(), whileLost);
});

test('2.0.1: the programs counter drops the programs of the lost context at the restore, and their disposal does not count down again', () => {
  const s = setup();
  const before = s.device.counters.programs;
  assert.ok(before >= 1);
  s.canvas.listeners.webglcontextlost({ preventDefault() {} });
  s.canvas.listeners.webglcontextrestored();
  assert.equal(s.device.counters.programs, 0);

  s.program.dispose();
  assert.equal(s.device.counters.programs, 0);
});

test('disposing the device stops listening to the canvas', () => {
  const s = setup();

  s.device.dispose();
  s.device.dispose();

  assert.equal(s.canvas.listeners.webglcontextlost, undefined);
  assert.equal(s.canvas.listeners.webglcontextrestored, undefined);
});

// ---- octopus 2.0: what the engine's transliteration needs (RD-34, RD-36, RD-38, RD-29)

test('explicit min and mag filters and per-axis wraps win over the short form', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.createTexture({ width: 2, height: 2, data: null },
    { filter: 'nearest', wrap: 'repeat', minFilter: 'linear-mipmap-nearest', magFilter: 'linear', wrapS: 'clamp' });

  assert.deepEqual(names(s.gl, 'texParameteri'), [
    ['TEXTURE_2D', 'TEXTURE_MIN_FILTER', 'LINEAR_MIPMAP_NEAREST'], ['TEXTURE_2D', 'TEXTURE_MAG_FILTER', 'LINEAR'],
    ['TEXTURE_2D', 'TEXTURE_WRAP_S', 'CLAMP_TO_EDGE'], ['TEXTURE_2D', 'TEXTURE_WRAP_T', 'REPEAT']
  ]);
  assert.equal(s.gl.callsTo('generateMipmap').length, 1, 'a mipmap min filter generates them');
});

test('upload() re-uploads a source at its new size on the same texture, and setParams() changes only the parameters', () => {
  const s = setup();
  const canvas = { width: 8, height: 4 };
  const texture = s.device.createTexture(canvas);
  const handle = texture.handle;
  s.gl.calls.length = 0;

  canvas.width = 16;
  texture.upload(canvas, { filter: 'nearest' });

  assert.equal(texture.handle, handle);
  assert.deepEqual([texture.width, texture.height], [16, 4]);
  assert.equal(s.gl.callsTo('texImage2D').length, 1);
  assert.equal(s.gl.callsTo('createTexture').length, 0);

  s.gl.calls.length = 0;
  texture.setParams({ wrap: 'repeat' });

  assert.equal(s.gl.callsTo('texImage2D').length, 0);
  assert.deepEqual(names(s.gl, 'texParameteri').map((a) => a[2]), ['LINEAR', 'LINEAR', 'REPEAT', 'REPEAT']);
});

test('setData() reallocates a buffer at the data\'s size and keeps its vertex arrays', () => {
  const s = setup();
  s.device.draw(call(s));
  s.gl.calls.length = 0;

  s.vertexBuffer.setData(new Float32Array(100));

  assert.equal(s.vertexBuffer.byteLength, 400);
  assert.equal(s.gl.callsTo('bufferData').length, 1);
  assert.equal(s.gl.callsTo('deleteVertexArray').length, 0);
});

test('a render target resizes its texture, floored and at least 1, and the same size does nothing', () => {
  const s = setup();
  const target = s.device.createTarget(10.7, 0.2);

  assert.deepEqual([target.width, target.height], [10, 1]);
  s.gl.calls.length = 0;

  target.resize(10, 1);
  assert.equal(s.gl.callsTo('texImage2D').length, 0);

  target.resize(32, 16);
  assert.deepEqual([target.width, target.height, target.texture.width, target.texture.height], [32, 16, 32, 16]);
  assert.equal(s.gl.callsTo('texImage2D').length, 1);
});

test('clear() honours the colour mask the last draw set, and the scissor given or none', () => {
  const s = setup();
  s.device.draw(call(s, { pipeline: s.device.pipeline({ colorMask: [false, false, false, true] }) }));
  s.gl.calls.length = 0;

  s.device.clear([0, 0, 0, 1], { x: 1, y: 2, width: 3, height: 4 });

  assert.deepEqual(names(s.gl, 'colorMask'), [], 'the mask the draw set stays: only alpha is cleared');
  assert.deepEqual(names(s.gl, 'scissor'), [[1, 2, 3, 4]]);
  assert.deepEqual(names(s.gl, 'clear').length, 1);
  s.gl.calls.length = 0;

  s.device.clear([0, 0, 0, 1]);

  assert.deepEqual(names(s.gl, 'disable'), [['SCISSOR_TEST']]);
});

test('clear() with a colour mask sets it through the cache first, so the next draw knows it', () => {
  const s = setup();
  s.device.clear([0, 0, 0, 1], null, [true, false, true, false]);
  assert.deepEqual(names(s.gl, 'colorMask'), [[true, false, true, false]]);
  s.gl.calls.length = 0;

  s.device.draw(call(s, { pipeline: s.device.pipeline({ colorMask: [true, false, true, false] }) }));
  assert.deepEqual(names(s.gl, 'colorMask'), [], 'the cache already holds that mask');
});

test('a null texture binds nothing on its unit and still points the sampler at it', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.draw(call(s, { textures: { uTexture: null } }));

  assert.deepEqual(names(s.gl, 'uniform1i'), [['loc:uTexture', 0]]);
});

test('the counters count texture binds and live programs', () => {
  const s = setup();
  const texture = s.device.createTexture({ width: 1, height: 1, data: null });
  s.device.counters.reset();

  s.device.draw(call(s, { textures: { uMask: texture } }));

  assert.equal(s.device.counters.textureBinds, 0, 'the texture is already on unit 0 from its upload');
  assert.equal(s.device.counters.programs, 1);
  s.program.dispose();
  assert.equal(s.device.counters.programs, 0);
});

test('a uniform value with fewer components than its type is not sent', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.draw(call(s, { uniforms: { uMVP: 1, uLights: [1, 2] } }));

  assert.equal(s.gl.callsTo('uniformMatrix4fv').length, 0);
  assert.equal(s.gl.callsTo('uniform4fv').length, 0);
});

test('currentTarget and targetDepth follow beginTarget and endTarget', () => {
  const s = setup();
  const target = s.device.createTarget(4, 4);

  s.device.beginTarget(target);
  assert.equal(s.device.currentTarget, target);
  assert.equal(s.device.targetDepth, 1);
  s.device.endTarget();
  assert.equal(s.device.currentTarget, null);
  assert.equal(s.device.targetDepth, 0);
});

test('checkProgram reports both stages\' errors at once and keeps nothing', () => {
  const s = setup();
  s.gl.shaderInfoLog = (shader) => (shader.source.includes('vertex') ? 'ERROR: 0:3: vertex broken' : 'ERROR: 0:7: fragment broken');
  const programsBefore = s.device.counters.programs;

  const errors = s.device.checkProgram('COMPILE_ERROR vertex', 'COMPILE_ERROR fragment');

  assert.deepEqual(errors.map((e) => [e.stage, e.line]), [['vertex', 3], ['fragment', 7]]);
  assert.equal(s.device.counters.programs, programsBefore);
});

test('checkProgram is empty for a program that builds, and deletes what it built', () => {
  const s = setup();
  const programsBefore = s.device.counters.programs;
  s.gl.calls.length = 0;

  assert.deepEqual(s.device.checkProgram('v', 'f'), []);
  assert.equal(s.device.counters.programs, programsBefore);
  assert.equal(s.gl.callsTo('deleteProgram').length, 1);
});

test('setUniform records a value as sent only when it was uploaded', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.draw(call(s, { uniforms: { uLights: [1, 2] } }));
  assert.equal(s.program.sent.has('uLights'), false);

  s.device.draw(call(s, { uniforms: { uLights: [1, 2, 3, 4] } }));
  assert.deepEqual(s.program.sent.get('uLights'), [1, 2, 3, 4]);
  assert.equal(s.gl.callsTo('uniform4fv').length, 1);
});

test('the triangle-fan and line-loop modes draw as TRIANGLE_FAN and LINE_LOOP', () => {
  const s = setup();
  s.gl.calls.length = 0;

  s.device.draw(call(s, { mode: 'triangle-fan' }));
  s.device.draw(call(s, { mode: 'line-loop', indexBuffer: s.indexBuffer }));

  assert.equal(s.gl.callsTo('drawArrays')[0].args[0], 'TRIANGLE_FAN');
  assert.equal(s.gl.callsTo('drawElements')[0].args[0], 'LINE_LOOP');
});

test('clear() and readPixels() do nothing while the context is lost', () => {
  const s = setup();
  s.canvas.listeners.webglcontextlost({ preventDefault() {} });
  s.gl.calls.length = 0;

  s.device.clear([0, 0, 0, 1]);
  s.device.readPixels(0, 0, 1, 1, new Uint8Array(4));

  assert.equal(s.gl.callsTo('clear').length, 0);
  assert.equal(s.gl.callsTo('readPixels').length, 0);
});
