// F2 (Doc/53): a shader compiles its program once, updateShader builds the new program before it lets go of the old
// one, the shader objects and replaced programs are deleted, and a compile or link error comes back as a result.
// These run a real OFShaderFactory over the fake GL (test/fake-webgl.js), which fails a shader whose source contains
// COMPILE_ERROR and a program with a shader whose source contains LINK_ERROR.
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../lib/index.js');
const { createFakeGL, makeGraphicDevice } = require('./fake-webgl');
const { captureConsole } = require('./helpers');

const { OFShaderAbstract, OFShaderFactory, OFShaderTexture, OFGLHelper, OFEnumShaderDataTypes: T } = lib;

const good = { vertex: 'void main() { gl_Position = vec4(0.0); }', fragment: 'void main() { gl_FragColor = vec4(1.0); }' };
const otherGood = { vertex: 'void main() { gl_Position = vec4(1.0); }', fragment: 'void main() { gl_FragColor = vec4(0.5); }' };

function codeInfo(uniformName) {
  return {
    attributeCount: 1,
    attributes: [{ inputName: 'aVertexPosition', inputVariableType: T.Vector3 }],
    uniformCount: 1,
    uniforms: [{ inputName: uniformName, inputVariableType: T.ICamera }]
  };
}

function makeFactory() {
  const gl = createFakeGL();
  const graphicDevice = makeGraphicDevice(lib, gl);
  return { gl, graphicDevice, factory: new OFShaderFactory(graphicDevice) };
}

const draw = (shader) => shader.draw({}, 'vbo', null, 'TRIANGLES', 'ibo', 6);
const programsUsed = (gl) => gl.callsTo('useProgram').map((c) => c.args[0]);
const silently = (fn) => { let result; const lines = captureConsole(() => { result = fn(); }); return { result, lines }; };

test('an abstract shader compiles and links its program once', () => {
  const { gl, factory } = makeFactory();

  new OFShaderAbstract(factory, good, codeInfo('uMVP'));

  assert.equal(gl.callsTo('createProgram').length, 1);
  assert.equal(gl.callsTo('createShader').length, 2);
  assert.equal(gl.callsTo('linkProgram').length, 1);
});

test('the shader objects are deleted once the program is linked, for both shader families', () => {
  for (const make of [
    (factory) => new OFShaderAbstract(factory, good, codeInfo('uMVP')),
    (factory) => new OFShaderTexture(factory, good)
  ]) {
    const { gl, factory } = makeFactory();

    make(factory);

    const created = gl.callsTo('createShader').length;
    const deleted = gl.callsTo('deleteShader').map((c) => c.args[0]);
    const attached = gl.callsTo('attachShader').map((c) => c.args[1]);
    assert.equal(created, 2);
    assert.deepEqual(new Set(deleted), new Set(attached));
    assert.equal(deleted.length, 2);
    // Deleted after the link, not before.
    const linkAt = gl.calls.findIndex((c) => c.name === 'linkProgram');
    assert.ok(gl.calls.findIndex((c) => c.name === 'deleteShader') > linkAt);
  }
});

test('updateShader builds the new program, swaps to it, deletes the old one and returns a result without errors', () => {
  const { gl, factory } = makeFactory();
  const shader = new OFShaderAbstract(factory, good, codeInfo('uMVP'));
  draw(shader);
  const [oldProgram] = programsUsed(gl);

  const result = shader.updateShader(otherGood, codeInfo('uOther'));

  assert.equal(result.hasErrors, false);
  assert.equal(result.errorMessage, null);
  assert.equal(result.failedStage, null);
  assert.ok(result.shaderProgram);
  assert.notEqual(result.shaderProgram, oldProgram);
  assert.deepEqual(gl.callsTo('deleteProgram').map((c) => c.args[0]), [oldProgram]);
  // The new program was linked before the old one was deleted (build, then swap).
  const lastLink = gl.calls.map((c) => c.name).lastIndexOf('linkProgram');
  assert.ok(gl.calls.findIndex((c) => c.name === 'deleteProgram') > lastLink);

  draw(shader);
  assert.equal(programsUsed(gl).at(-1), result.shaderProgram);
  assert.equal(shader.shaderCodeInfo.uniforms[0].inputName, 'uOther');
  assert.ok(gl.callsTo('getUniformLocation').some((c) => c.args[0] === result.shaderProgram && c.args[1] === 'uOther'));
  assert.equal(shader.lastBuildResult, result);
});

test('a compile error in updateShader is returned, and the shader keeps its program, inputs and locations', () => {
  const { gl, factory } = makeFactory();
  const info = codeInfo('uMVP');
  const shader = new OFShaderAbstract(factory, good, info);
  draw(shader);
  const [oldProgram] = programsUsed(gl);
  const shadersBefore = gl.callsTo('createShader').length;

  const { result } = silently(() => shader.updateShader({ vertex: 'COMPILE_ERROR', fragment: good.fragment }, codeInfo('uOther')));

  assert.equal(result.hasErrors, true);
  assert.equal(result.shaderProgram, null);
  assert.equal(result.failedStage, 'vertex');
  assert.match(result.errorMessage, /VERTEX_SHADER did not compile/);
  // Nothing was attached to a program, and both new shader objects were deleted.
  assert.equal(gl.callsTo('attachShader').filter((c) => !c.args[1]).length, 0);
  const newShaders = gl.callsTo('createShader').length - shadersBefore;
  assert.equal(newShaders, 2);
  assert.equal(gl.callsTo('deleteShader').length, 2 + newShaders);
  assert.equal(gl.callsTo('deleteProgram').length, 0);

  // Still the old program, inputs and uniform locations.
  assert.equal(shader.shaderCodeInfo, info);
  assert.equal(shader.uMVP, 'loc:uMVP');
  draw(shader);
  assert.equal(programsUsed(gl).at(-1), oldProgram);
  assert.equal(gl.callsTo('drawElements').length, 2);
});

test('a link error in updateShader is returned; the failed program is deleted and the old one kept', () => {
  const { gl, factory } = makeFactory();
  const shader = new OFShaderAbstract(factory, good, codeInfo('uMVP'));
  draw(shader);
  const [oldProgram] = programsUsed(gl);

  const { result } = silently(() => shader.updateShader({ vertex: 'LINK_ERROR', fragment: good.fragment }, codeInfo('uOther')));

  assert.equal(result.hasErrors, true);
  assert.equal(result.shaderProgram, null);
  assert.equal(result.failedStage, 'link');
  assert.equal(result.errorMessage, 'the program did not link');
  const failedProgram = gl.callsTo('linkProgram')[1].args[0];
  assert.notEqual(failedProgram, oldProgram);
  assert.deepEqual(gl.callsTo('deleteProgram').map((c) => c.args[0]), [failedProgram]);

  draw(shader);
  assert.equal(programsUsed(gl).at(-1), oldProgram);
});

test('a compile error is still reported on the console, for callers that ignore the result', () => {
  const { factory } = makeFactory();
  const shader = new OFShaderAbstract(factory, good, codeInfo('uMVP'));

  const { lines } = silently(() => shader.updateShader({ vertex: good.vertex, fragment: 'COMPILE_ERROR' }, codeInfo('uMVP')));

  assert.equal(lines.filter((l) => l.level === 'error').length, 1);
  assert.match(lines[0].text, /FRAGMENT_SHADER did not compile/);
});

test('a shader whose first build fails is created without throwing, reports the error and draws nothing', () => {
  const { gl, factory } = makeFactory();

  const { result: shader, lines } = silently(() =>
    new OFShaderAbstract(factory, { vertex: 'COMPILE_ERROR', fragment: good.fragment }, codeInfo('uMVP')));

  assert.equal(shader.lastBuildResult.hasErrors, true);
  assert.equal(shader.lastBuildResult.failedStage, 'vertex');
  assert.equal(lines.filter((l) => l.level === 'error').length, 1);
  assert.equal(gl.callsTo('createProgram').length, 0);

  draw(shader);
  assert.equal(gl.callsTo('drawElements').length, 0);

  // A later, good source makes it usable.
  const result = shader.updateShader(good, codeInfo('uMVP'));
  assert.equal(result.hasErrors, false);
  assert.equal(gl.callsTo('deleteProgram').length, 0);
  draw(shader);
  assert.equal(gl.callsTo('drawElements').length, 1);
});

test('instanceShader returns null on a compile or link error instead of throwing', () => {
  const { gl, factory } = makeFactory();

  silently(() => {
    assert.equal(factory.instanceShader({ vertex: 'COMPILE_ERROR', fragment: good.fragment }), null);
    assert.equal(factory.instanceShader({ vertex: 'LINK_ERROR', fragment: good.fragment }), null);
  });

  assert.equal(gl.callsTo('deleteShader').length, 4);
  assert.equal(gl.callsTo('deleteProgram').length, 1);
});

test('OFGLHelper.buildProgram returns the linked program, or the failing stage and its log', () => {
  const { gl } = makeFactory();

  const ok = OFGLHelper.buildProgram(gl, good.vertex, good.fragment);
  assert.equal(ok.hasErrors, false);
  assert.ok(ok.shaderProgram);

  const bad = OFGLHelper.buildProgram(gl, good.vertex, 'COMPILE_ERROR');
  assert.equal(bad.hasErrors, true);
  assert.equal(bad.failedStage, 'fragment');
  assert.match(bad.errorMessage, /FRAGMENT_SHADER did not compile/);
});

test('OFGLHelper.compileShader deletes a shader that did not compile, and createProgram refuses a missing shader', () => {
  const { gl } = makeFactory();

  silently(() => {
    assert.equal(OFGLHelper.compileShader(gl, 'COMPILE_ERROR', gl.VERTEX_SHADER), null);
    assert.equal(OFGLHelper.createProgram(gl, null, null), null);
  });

  assert.equal(gl.callsTo('deleteShader').length, 1);
  assert.equal(gl.callsTo('createProgram').length, 0);
});
