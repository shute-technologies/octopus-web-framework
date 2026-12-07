// A WebGL stand-in for the render tests. Every method call is recorded in `calls`. Constants
// (upper-case names such as TEXTURE3 or ELEMENT_ARRAY_BUFFER) read as their own name.
// `attribLocations` maps attribute names to the location getAttribLocation returns (default 0).
// Render targets: `extensions` maps extension names to what getExtension returns (default none),
// `framebufferStatus` is what checkFramebufferStatus returns (default complete), and
// `enabled` is the set of capabilities isEnabled reports (enable/disable keep it).
// Shaders and programs: a shader whose source contains COMPILE_ERROR fails to compile, and a program
// with an attached shader whose source contains LINK_ERROR fails to link. attachShader throws on a
// missing shader, as WebGL does.

function createFakeGL(attribLocations = {}, extend = null) {
  const calls = [];
  const target = {
    calls,
    attribLocations,
    callsTo(name) { return calls.filter((c) => c.name === name); },
    getUniformLocation(program, name) { calls.push({ name: 'getUniformLocation', args: [program, name] }); return `loc:${name}`; },
    getAttribLocation(program, name) {
      calls.push({ name: 'getAttribLocation', args: [program, name] });
      return name in target.attribLocations ? target.attribLocations[name] : 0;
    },
    createTexture() { calls.push({ name: 'createTexture', args: [] }); return { texture: calls.length }; },
    createBuffer() { calls.push({ name: 'createBuffer', args: [] }); return { buffer: calls.length }; },
    createFramebuffer() { calls.push({ name: 'createFramebuffer', args: [] }); return { framebuffer: calls.length }; },
    // Tracked by bindFramebuffer/bindTexture, so getParameter reports what is bound (texture: on the active unit).
    bindings: { FRAMEBUFFER_BINDING: null, TEXTURE_BINDING_2D: null },
    bindFramebuffer(t, fb) { calls.push({ name: 'bindFramebuffer', args: [t, fb] }); target.bindings.FRAMEBUFFER_BINDING = fb; },
    bindTexture(t, tex) { calls.push({ name: 'bindTexture', args: [t, tex] }); target.bindings.TEXTURE_BINDING_2D = tex; },
    getParameter(name) {
      calls.push({ name: 'getParameter', args: [name] });
      return name in target.bindings ? target.bindings[name] : null;
    },
    extensions: {},
    framebufferStatus: 'FRAMEBUFFER_COMPLETE',
    enabled: new Set(),
    getExtension(name) { calls.push({ name: 'getExtension', args: [name] }); return target.extensions[name] || null; },
    checkFramebufferStatus(t) { calls.push({ name: 'checkFramebufferStatus', args: [t] }); return target.framebufferStatus; },
    isEnabled(cap) { return target.enabled.has(cap); },
    enable(cap) { calls.push({ name: 'enable', args: [cap] }); target.enabled.add(cap); },
    disable(cap) { calls.push({ name: 'disable', args: [cap] }); target.enabled.delete(cap); },
    uniformMatrix4fv(location, transpose, matrix) {
      // Copy: callers may legitimately reuse the array after the call, as WebGL itself copies it.
      calls.push({ name: 'uniformMatrix4fv', args: [location, transpose, Array.from(matrix)] });
    },
    bufferData(target, data, usage) { calls.push({ name: 'bufferData', args: [target, Array.from(data), usage] }); },
    createShader(type) {
      calls.push({ name: 'createShader', args: [type] });
      return { shader: calls.length, type, source: '' };
    },
    shaderSource(shader, source) { calls.push({ name: 'shaderSource', args: [shader, source] }); shader.source = source; },
    getShaderParameter(shader, pname) {
      calls.push({ name: 'getShaderParameter', args: [shader, pname] });
      return pname === 'COMPILE_STATUS' ? !shader.source.includes('COMPILE_ERROR') : null;
    },
    getShaderInfoLog(shader) { return `${shader.type} did not compile`; },
    createProgram() { calls.push({ name: 'createProgram', args: [] }); return { program: calls.length, shaders: [] }; },
    attachShader(program, shader) {
      calls.push({ name: 'attachShader', args: [program, shader] });
      if (!shader) { throw new TypeError("Failed to execute 'attachShader': parameter 2 is not of type 'WebGLShader'."); }
      program.shaders.push(shader);
    },
    getProgramParameter(program, pname) {
      calls.push({ name: 'getProgramParameter', args: [program, pname] });
      return pname === 'LINK_STATUS' ? !(program.shaders || []).some((s) => s.source.includes('LINK_ERROR')) : null;
    },
    getProgramInfoLog() { return 'the program did not link'; }
  };

  if (extend) { extend(target, calls); }

  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) { return obj[prop]; }
      if (typeof prop === 'string' && /^[A-Z0-9_]+$/.test(prop)) { return prop; }
      return (...args) => { calls.push({ name: prop, args }); };
    }
  });
}

module.exports = { createFakeGL };

/**
 * A real OFGraphicDevice over `gl`. Its constructor needs a running framework, so the state the
 * render path reads is set directly. `deviceCamera` is what its render camera returns (as a fresh
 * copy, like OFRenderCamera).
 */
function makeGraphicDevice(lib, gl, deviceCamera) {
  const { mat4 } = require('gl-matrix');
  const cameraMatrix = deviceCamera || mat4.create();

  return Object.assign(Object.create(lib.OFGraphicDevice.prototype), {
    _graphicContext: gl,
    _renderCamera: { get transformedMatrix() { return mat4.clone(cameraMatrix); } },
    _enabledVertexAttributes: new Set(),
    // Field initializers do not run on a device made with Object.create.
    elapsedSeconds: 0,
    currentViewport: { x: 0, y: 0, width: 0, height: 0 },
    sharedUniforms: new Map(),
    _currentFramebuffer: null,
    _renderTargetStack: []
  });
}

module.exports.makeGraphicDevice = makeGraphicDevice;

/**
 * A real OFShaderAbstract on top of the fake GL. `uniforms` is a list of [inputName, OFEnumShaderDataTypes, inputGLSLType?].
 * `deviceCamera` is what the device's render camera returns (as a fresh copy, like OFRenderCamera).
 * `options.attributes`: [inputName, OFEnumShaderDataTypes] pairs (default: one Vector3 aVertexPosition).
 * `options.graphicDevice`: a device shared with other shaders; its gl is used.
 */
function makeAbstractShader(lib, uniforms, deviceCamera, options = {}) {
  const { OFShaderAbstract, OFEnumShaderDataTypes } = lib;
  const graphicDevice = options.graphicDevice || makeGraphicDevice(lib, createFakeGL(), deviceCamera);
  const gl = graphicDevice.graphicContext;
  const attributes = options.attributes || [['aVertexPosition', OFEnumShaderDataTypes.Vector3]];
  const shaderFactory = {
    graphicDevice,
    instanceShader: () => ({ program: 'p' }),
    buildProgram: () => ({ shaderProgram: { program: 'p' }, hasErrors: false, errorMessage: null, failedStage: null })
  };
  const shaderCodeInfo = {
    attributeCount: attributes.length,
    attributes: attributes.map(([inputName, inputVariableType]) => ({ inputName, inputVariableType })),
    uniformCount: uniforms.length,
    uniforms: uniforms.map(([inputName, inputVariableType, inputGLSLType]) => ({ inputName, inputVariableType, inputGLSLType }))
  };

  return { shader: new OFShaderAbstract(shaderFactory, {}, shaderCodeInfo), gl, graphicDevice };
}

module.exports.makeAbstractShader = makeAbstractShader;

/**
 * A WebGL2 stand-in for octopus 1.8's OFDevice tests: createFakeGL plus the state getParameter reports (program, vertex
 * array, array buffer, framebuffer, viewport, blend factors, colour mask, scissor box, active unit, texture, pixel
 * store), vertex arrays, program reflection (`gl.reflection = { attributes: [{ name, type, size }], uniforms: [...] }`),
 * and logs a test sets (`gl.shaderInfoLog = (shader) => ...`, `gl.programInfoLog`). A buffer's size is `bufferData`'s
 * second argument when it is a number.
 */
function createFakeGL2(attribLocations = {}) {
  return createFakeGL(attribLocations, (target, calls) => {
    const record = (name, args) => calls.push({ name, args });
    const bindings = target.bindings;

    Object.assign(bindings, {
      CURRENT_PROGRAM: null, VERTEX_ARRAY_BINDING: null, ARRAY_BUFFER_BINDING: null, ACTIVE_TEXTURE: 'TEXTURE0',
      VIEWPORT: [0, 0, 300, 150], COLOR_WRITEMASK: [true, true, true, true], SCISSOR_BOX: [0, 0, 300, 150],
      BLEND_SRC_RGB: 'ONE', BLEND_DST_RGB: 'ZERO', BLEND_SRC_ALPHA: 'ONE', BLEND_DST_ALPHA: 'ZERO',
      UNPACK_FLIP_Y_WEBGL: false, UNPACK_PREMULTIPLY_ALPHA_WEBGL: false,
      MAX_TEXTURE_IMAGE_UNITS: 16, MAX_TEXTURE_SIZE: 4096, MAX_VERTEX_ATTRIBS: 16
    });
    target.reflection = { attributes: [], uniforms: [] };
    target.drawingBufferWidth = 300;
    target.drawingBufferHeight = 150;
    target.shaderInfoLog = null;
    target.programInfoLog = null;

    target.useProgram = (program) => { record('useProgram', [program]); bindings.CURRENT_PROGRAM = program; };
    target.createVertexArray = () => { record('createVertexArray', []); return { vao: calls.length }; };
    target.bindVertexArray = (vao) => { record('bindVertexArray', [vao]); bindings.VERTEX_ARRAY_BINDING = vao; };
    target.bindBuffer = (t, buffer) => { record('bindBuffer', [t, buffer]); if (t === 'ARRAY_BUFFER') { bindings.ARRAY_BUFFER_BINDING = buffer; } };
    target.activeTexture = (unit) => { record('activeTexture', [unit]); bindings.ACTIVE_TEXTURE = unit; };
    target.viewport = (...args) => { record('viewport', args); bindings.VIEWPORT = args; };
    target.scissor = (...args) => { record('scissor', args); bindings.SCISSOR_BOX = args; };
    target.colorMask = (...args) => { record('colorMask', args); bindings.COLOR_WRITEMASK = args; };
    target.blendFuncSeparate = (...args) => {
      record('blendFuncSeparate', args);
      [bindings.BLEND_SRC_RGB, bindings.BLEND_DST_RGB, bindings.BLEND_SRC_ALPHA, bindings.BLEND_DST_ALPHA] = args;
    };
    target.pixelStorei = (name, value) => { record('pixelStorei', [name, value]); bindings[name] = value; };
    target.bufferData = (t, data, usage) => { record('bufferData', [t, typeof data === 'number' ? data : Array.from(data), usage]); };
    target.getShaderInfoLog = (shader) => (target.shaderInfoLog ? target.shaderInfoLog(shader) : `${shader.type} did not compile`);
    target.getProgramInfoLog = () => target.programInfoLog || 'the program did not link';
    target.getProgramParameter = (program, pname) => {
      record('getProgramParameter', [program, pname]);
      if (pname === 'LINK_STATUS') { return !(program.shaders || []).some((sh) => sh.source.includes('LINK_ERROR')); }
      if (pname === 'ACTIVE_ATTRIBUTES') { return target.reflection.attributes.length; }
      if (pname === 'ACTIVE_UNIFORMS') { return target.reflection.uniforms.length; }
      return null;
    };
    target.getActiveAttrib = (program, index) => target.reflection.attributes[index];
    target.getActiveUniform = (program, index) => target.reflection.uniforms[index];
    target.getUniformLocation = (program, name) => { record('getUniformLocation', [program, name]); return `loc:${name}`; };
  });
}

/** A canvas whose getContext hands out `gl` for 'webgl2' only; `requests` records each call and `listeners` each addEventListener. */
function createFakeCanvas(gl) {
  const canvas = {
    requests: [],
    listeners: {},
    getContext(type, attributes) { canvas.requests.push({ type, attributes }); return type === 'webgl2' ? gl : null; },
    addEventListener(name, listener) { canvas.listeners[name] = listener; },
    removeEventListener(name) { delete canvas.listeners[name]; }
  };

  return canvas;
}

module.exports.createFakeGL2 = createFakeGL2;
module.exports.createFakeCanvas = createFakeCanvas;
