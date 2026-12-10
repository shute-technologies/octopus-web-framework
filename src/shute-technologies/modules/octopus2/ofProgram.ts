import type { OFStateCacheV2 } from './ofStateCacheV2';
import type { OFBuffer } from './ofDeviceResources';
import type { OFUniformValue } from './ofDeviceTypes';

/** The step of building a program that failed. */
export type OFProgramStage = 'vertex' | 'fragment' | 'link';

/**
 * Why a program did not build (RD-37, Doc/53 F2): returned by `OFDevice.createProgram` instead of a program, never
 * thrown. Nothing the failed build created is left allocated.
 */
export class OFProgramError {
  constructor(
    /** The step that failed. */
    readonly stage: OFProgramStage,
    /** The line of the first error in that stage's source (1-based), or null when the log names none. */
    readonly line: number | null,
    /** The first error's message, without the position. */
    readonly message: string,
    /** The whole info log. */
    readonly log: string
  ) {}
}

/** An attribute the program reads, by reflection. */
export interface OFProgramAttribute { readonly name: string; readonly location: number; readonly type: number; readonly size: number; }
/** A uniform the program declares, by reflection. An array's name has no `[0]`. */
export interface OFProgramUniform { readonly name: string; readonly location: WebGLUniformLocation; readonly type: number; readonly size: number; }

interface OFVertexArrayEntry { vao: WebGLVertexArrayObject; vertexBuffer: OFBuffer; indexBuffer: OFBuffer | null; }

/**
 * A linked program with its attributes and uniforms found by reflection (RD-37): locations live in maps, not on the
 * instance (Doc/53 F6), so a uniform named `draw` is a map key like any other. Compiled once, its shaders deleted
 * after linking. Made by `OFDevice.createProgram`.
 */
export class OFProgram {
  /** @internal The values sent to each uniform, to skip a send of the same value. */
  readonly sent = new Map<string, number[]>();
  /** @internal The vertex arrays made for this program, by layout and buffers. */
  readonly vertexArrays = new Map<string, OFVertexArrayEntry>();

  private _handle: WebGLProgram | null;
  /** The context generation it was made under (2.0.1). */
  private readonly _generation: number;

  get handle(): WebGLProgram | null { return this._handle; }
  get isDisposed(): boolean { return this._handle === null; }

  constructor(
    private readonly _cache: OFStateCacheV2,
    handle: WebGLProgram,
    readonly attributes: ReadonlyMap<string, OFProgramAttribute>,
    readonly uniforms: ReadonlyMap<string, OFProgramUniform>
  ) {
    this._handle = handle;
    this._generation = _cache.generation;
  }

  /**
   * Compiles `vertex` and `fragment`, links and reflects. Both stages are compiled even when the first fails; the error
   * is the vertex stage's when both failed.
   */
  static compile(cache: OFStateCacheV2, vertex: string, fragment: string): OFProgram | OFProgramError {
    const gl = cache.gl;
    const compiledVertex = OFProgram.compileStage(gl, vertex, gl.VERTEX_SHADER, 'vertex');
    const compiledFragment = OFProgram.compileStage(gl, fragment, gl.FRAGMENT_SHADER, 'fragment');

    if (compiledVertex instanceof OFProgramError || compiledFragment instanceof OFProgramError) {
      if (!(compiledVertex instanceof OFProgramError)) { gl.deleteShader(compiledVertex); }
      if (!(compiledFragment instanceof OFProgramError)) { gl.deleteShader(compiledFragment); }

      return compiledVertex instanceof OFProgramError ? compiledVertex : compiledFragment as OFProgramError;
    }

    const shaders = [compiledVertex, compiledFragment];
    const handle = gl.createProgram();

    if (!handle) {
      shaders.forEach((shader) => gl.deleteShader(shader));
      return new OFProgramError('link', null, 'createProgram returned no program', '');
    }

    shaders.forEach((shader) => gl.attachShader(handle, shader));
    gl.linkProgram(handle);

    // The program keeps what it needs: the shader objects go now, linked or not.
    shaders.forEach((shader) => { gl.detachShader(handle, shader); gl.deleteShader(shader); });

    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(handle) || 'the program did not link';

      gl.deleteProgram(handle);

      return OFProgram.errorOf('link', log);
    }

    cache.counters.programs++;

    return new OFProgram(cache, handle, OFProgram.reflectAttributes(gl, handle), OFProgram.reflectUniforms(gl, handle));
  }

  /**
   * Every error of building `vertex` and `fragment`: each stage's that did not compile, else the link's; empty when the
   * program builds. Nothing is kept: for an editor that reports both stages at once (`OFDevice.checkProgram`).
   */
  static check(cache: OFStateCacheV2, vertex: string, fragment: string): OFProgramError[] {
    const gl = cache.gl;
    const compiledVertex = OFProgram.compileStage(gl, vertex, gl.VERTEX_SHADER, 'vertex');
    const compiledFragment = OFProgram.compileStage(gl, fragment, gl.FRAGMENT_SHADER, 'fragment');
    const errors = [compiledVertex, compiledFragment].filter((stage) => stage instanceof OFProgramError) as OFProgramError[];

    if (errors.length > 0) {
      if (!(compiledVertex instanceof OFProgramError)) { gl.deleteShader(compiledVertex); }
      if (!(compiledFragment instanceof OFProgramError)) { gl.deleteShader(compiledFragment); }

      return errors;
    }

    const built = OFProgram.compile(cache, vertex, fragment);

    gl.deleteShader(compiledVertex as WebGLShader);
    gl.deleteShader(compiledFragment as WebGLShader);

    if (built instanceof OFProgramError) { return [built]; }

    built.dispose();

    return [];
  }

  /** Sends `value` to the uniform `name`, unless it is the value sent last. A name the program does not declare is ignored. */
  setUniform(name: string, value: OFUniformValue): void {
    const uniform = this.uniforms.get(name);

    if (!uniform) { return; }

    const numbers = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    const known = this.sent.get(name);

    if (known && OFProgram.sameValue(known, numbers)) { return; }

    // A value GL would refuse is not recorded as sent: the program still holds the one before it.
    if (!OFProgram.upload(this._cache.gl, uniform, numbers)) { return; }

    const stored = known || [];

    if (typeof numbers === 'number') { stored.length = 1; stored[0] = numbers; } else {
      stored.length = numbers.length;
      for (let i = 0; i < numbers.length; i++) { stored[i] = numbers[i]; }
    }

    this.sent.set(name, stored);
  }

  /** Deletes the program and the vertex arrays made for it. Calling it again does nothing. */
  dispose(): void {
    if (!this._handle) { return; }

    this.vertexArrays.forEach((entry) => {
      this._cache.forgetVertexArray(entry.vao);
      this._cache.gl.deleteVertexArray(entry.vao);
    });
    this.vertexArrays.clear();
    this._cache.forgetProgram(this._handle);
    this._cache.gl.deleteProgram(this._handle);
    // A program of a lost context was already uncounted when the context was restored.
    if (this._generation === this._cache.generation) { this._cache.counters.programs--; }
    this._handle = null;
  }

  /** @internal Deletes the vertex arrays that name `buffer`; its disposal calls this. */
  dropVertexArraysOf(buffer: OFBuffer): void {
    this.vertexArrays.forEach((entry, key) => {
      if (entry.vertexBuffer === buffer || entry.indexBuffer === buffer) {
        this._cache.forgetVertexArray(entry.vao);
        this._cache.gl.deleteVertexArray(entry.vao);
        this.vertexArrays.delete(key);
      }
    });
  }

  private static sameValue(known: number[], value: number | ArrayLike<number>): boolean {
    if (typeof value === 'number') { return known.length === 1 && known[0] === value; }
    if (known.length !== value.length) { return false; }

    for (let i = 0; i < known.length; i++) { if (known[i] !== value[i]) { return false; } }

    return true;
  }

  /** Components one value of a uniform type takes; 1 for scalars and samplers. */
  private static componentsOf(gl: WebGL2RenderingContext, type: number): number {
    switch (type) {
      case gl.FLOAT_VEC2: case gl.INT_VEC2: case gl.BOOL_VEC2: return 2;
      case gl.FLOAT_VEC3: case gl.INT_VEC3: case gl.BOOL_VEC3: return 3;
      case gl.FLOAT_VEC4: case gl.INT_VEC4: case gl.BOOL_VEC4: case gl.FLOAT_MAT2: return 4;
      case gl.FLOAT_MAT3: return 9;
      case gl.FLOAT_MAT4: return 16;
      default: return 1;
    }
  }

  /**
   * Sends a value of every uniform type (RD-29): float, int and bool scalars and vectors, matrices and samplers. A value
   * with fewer components than the type takes is not sent (GL would refuse it with INVALID_OPERATION and keep the old one):
   * false then, true when sent.
   */
  // tslint:disable-next-line: cyclomatic-complexity
  private static upload(gl: WebGL2RenderingContext, uniform: OFProgramUniform, value: number | ArrayLike<number>): boolean {
    const location = uniform.location;
    const components = OFProgram.componentsOf(gl, uniform.type);
    const array = typeof value === 'number' ? null : value;
    const scalar = typeof value === 'number' ? value : 0;

    if (array ? array.length < components : components > 1) { return false; }

    switch (uniform.type) {
      case gl.FLOAT: if (array) { gl.uniform1fv(location, array as Float32Array); } else { gl.uniform1f(location, scalar); } break;
      case gl.FLOAT_VEC2: gl.uniform2fv(location, array as Float32Array); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(location, array as Float32Array); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(location, array as Float32Array); break;
      case gl.FLOAT_MAT2: gl.uniformMatrix2fv(location, false, array as Float32Array); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(location, false, array as Float32Array); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(location, false, array as Float32Array); break;
      case gl.INT_VEC2: case gl.BOOL_VEC2: gl.uniform2iv(location, array as Int32Array); break;
      case gl.INT_VEC3: case gl.BOOL_VEC3: gl.uniform3iv(location, array as Int32Array); break;
      case gl.INT_VEC4: case gl.BOOL_VEC4: gl.uniform4iv(location, array as Int32Array); break;
      default: if (array) { gl.uniform1iv(location, array as Int32Array); } else { gl.uniform1i(location, scalar); } break;
    }

    return true;
  }

  private static compileStage(gl: WebGL2RenderingContext, source: string, type: number,
    stage: 'vertex' | 'fragment'): WebGLShader | OFProgramError {
    const shader = gl.createShader(type);

    if (!shader) { return new OFProgramError(stage, null, `createShader returned no ${stage} shader`, ''); }

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { return shader; }

    const log = gl.getShaderInfoLog(shader) || `the ${stage} shader did not compile`;

    gl.deleteShader(shader);

    return OFProgram.errorOf(stage, log);
  }

  /** Reads the first error of a log: `ERROR: 0:12: message` (ANGLE, most browsers) or `0(12) : error C0000: message`. */
  private static errorOf(stage: OFProgramStage, log: string): OFProgramError {
    const angle = /ERROR:\s*\d+:(\d+):\s*([^\r\n]*)/.exec(log);

    if (angle) { return new OFProgramError(stage, Number(angle[1]), angle[2].trim(), log); }

    const nvidia = /\d+\((\d+)\)\s*:\s*error[^:]*:\s*([^\r\n]*)/i.exec(log);

    if (nvidia) { return new OFProgramError(stage, Number(nvidia[1]), nvidia[2].trim(), log); }

    return new OFProgramError(stage, null, (log.split(/\r?\n/).find((line) => line.trim()) || log).trim(), log);
  }

  private static reflectAttributes(gl: WebGL2RenderingContext, handle: WebGLProgram): Map<string, OFProgramAttribute> {
    const attributes = new Map<string, OFProgramAttribute>();
    const count = gl.getProgramParameter(handle, gl.ACTIVE_ATTRIBUTES) as number;

    for (let i = 0; i < count; i++) {
      const info = gl.getActiveAttrib(handle, i);

      if (!info || info.name.startsWith('gl_')) { continue; }

      attributes.set(info.name, { name: info.name, location: gl.getAttribLocation(handle, info.name), type: info.type, size: info.size });
    }

    return attributes;
  }

  private static reflectUniforms(gl: WebGL2RenderingContext, handle: WebGLProgram): Map<string, OFProgramUniform> {
    const uniforms = new Map<string, OFProgramUniform>();
    const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number;

    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(handle, i);

      if (!info) { continue; }

      const location = gl.getUniformLocation(handle, info.name);

      // A uniform in a block has no location.
      if (location === null || location === undefined) { continue; }

      const name = info.name.replace(/\[0\]$/, '');

      uniforms.set(name, { name, location, type: info.type, size: info.size });
    }

    return uniforms;
  }
}
