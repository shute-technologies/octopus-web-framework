import type { OFDeviceCounters } from './ofDeviceTypes';
import type { OFPipeline } from './ofPipeline';

/** A counters object with every count at zero. */
export function createDeviceCounters(): OFDeviceCounters {
  return {
    draws: 0,
    binds: 0,
    textureBinds: 0,
    stateChanges: 0,
    targetPasses: 0,
    programs: 0,
    reset(): void { this.draws = 0; this.binds = 0; this.textureBinds = 0; this.stateChanges = 0; this.targetPasses = 0; }
  };
}

type Maybe<T> = T | null | undefined;

/**
 * The GL state the device skips setting when unchanged (RD-36, Doc/53 P3.7): the program, the pipeline (blend, colour
 * mask, scissor), the framebuffer and viewport, the buffers bound to the vertex target, the vertex array, the texture
 * units, and (in each OFProgram) the uniform values. `undefined` means unknown, which always sets.
 *
 * Every GL call the device makes about this state goes through here, so the cache cannot drift unless a host calls GL
 * on the same context itself; then it calls `invalidate()`. A target bind changes the framebuffer and the viewport and
 * invalidates nothing else.
 *
 * Index buffers are vertex array state: one is bound outside a vertex array only to upload to it, with the vertex array
 * unbound, and that binding is cached; inside a vertex array it is set once, when the array is made.
 */
export class OFStateCacheV2 {
  private _program: Maybe<WebGLProgram>;
  private _vertexArray: Maybe<WebGLVertexArrayObject>;
  private _arrayBuffer: Maybe<WebGLBuffer>;
  private _indexBufferOutsideVertexArray: Maybe<WebGLBuffer>;
  private _framebuffer: Maybe<WebGLFramebuffer>;
  private _viewport: number[] | null = null;
  private _blendEnabled: boolean | undefined;
  private _blendFactors: number[] | null = null;
  private _colorMask: boolean[] | null = null;
  private _scissorEnabled: boolean | undefined;
  private _scissorBox: number[] | null = null;
  private _activeUnit: number | undefined;
  private _units: Array<Maybe<WebGLTexture>> = [];

  constructor(readonly gl: WebGL2RenderingContext, readonly counters: OFDeviceCounters) {
    this.invalidate();
  }

  /** How many times the context was restored: what was made under an earlier number died with its context (2.0.1). */
  generation = 0;

  /** Forgets everything: a host that used the context itself, or a context that was lost and restored. */
  invalidate(): void {
    this._program = undefined;
    this._vertexArray = undefined;
    this._arrayBuffer = undefined;
    this._indexBufferOutsideVertexArray = undefined;
    this._framebuffer = undefined;
    this._viewport = null;
    this._blendEnabled = undefined;
    this._blendFactors = null;
    this._colorMask = null;
    this._scissorEnabled = undefined;
    this._scissorBox = null;
    this._activeUnit = undefined;
    this._units = [];
  }

  /** The framebuffer last bound: null is the canvas, undefined unknown. */
  get framebuffer(): Maybe<WebGLFramebuffer> { return this._framebuffer; }

  /** The viewport last set, or null when unknown. */
  get viewport(): ReadonlyArray<number> | null { return this._viewport; }

  useProgram(program: WebGLProgram | null): void {
    if (this._program === program) { return; }

    this._program = program;
    this.gl.useProgram(program);
    this.counters.stateChanges++;
  }

  bindVertexArray(vertexArray: WebGLVertexArrayObject | null): void {
    if (this._vertexArray === vertexArray) { return; }

    this._vertexArray = vertexArray;
    this.gl.bindVertexArray(vertexArray);
    this.counters.binds++;
  }

  /** Binds `buffer` as the vertex buffer (ARRAY_BUFFER), or, for an upload, as an index buffer with no vertex array bound. */
  bindBuffer(kind: 'vertex' | 'index', buffer: WebGLBuffer | null): void {
    const gl = this.gl;

    if (kind === 'vertex') {
      if (this._arrayBuffer === buffer) { return; }

      this._arrayBuffer = buffer;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    } else {
      // The element array binding belongs to the bound vertex array: unbind it first so the upload cannot change one.
      this.bindVertexArray(null);

      if (this._indexBufferOutsideVertexArray === buffer) { return; }

      this._indexBufferOutsideVertexArray = buffer;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    }

    this.counters.binds++;
  }

  /** Binds `buffer` as the index buffer of the vertex array that is bound now (the one being made). Not cached. */
  bindIndexBufferInVertexArray(buffer: WebGLBuffer | null): void {
    this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, buffer);
    this.counters.binds++;
  }

  /** Binds `texture` to TEXTURE_2D on `unit`. */
  bindTexture(unit: number, texture: WebGLTexture | null): void {
    const gl = this.gl;

    // Already there: the unit need not even be made active.
    if (this._units[unit] === texture) { return; }

    if (this._activeUnit !== unit) {
      this._activeUnit = unit;
      gl.activeTexture((gl as unknown as { [name: string]: number })['TEXTURE' + unit]);
      this.counters.stateChanges++;
    }

    this._units[unit] = texture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    this.counters.binds++;
    this.counters.textureBinds++;
  }

  bindFramebuffer(framebuffer: WebGLFramebuffer | null): void {
    if (this._framebuffer === framebuffer) { return; }

    this._framebuffer = framebuffer;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, framebuffer);
    this.counters.binds++;
  }

  setViewport(x: number, y: number, width: number, height: number): void {
    const known = this._viewport;

    if (known && known[0] === x && known[1] === y && known[2] === width && known[3] === height) { return; }

    this._viewport = [x, y, width, height];
    this.gl.viewport(x, y, width, height);
    this.counters.stateChanges++;
  }

  /** Sets the parts of `pipeline` that differ from what is set. */
  applyPipeline(pipeline: OFPipeline): void {
    const gl = this.gl;

    if (this._blendEnabled !== pipeline.blendEnabled) {
      this._blendEnabled = pipeline.blendEnabled;
      if (pipeline.blendEnabled) { gl.enable(gl.BLEND); } else { gl.disable(gl.BLEND); }
      this.counters.stateChanges++;
    }

    if (pipeline.blendEnabled) {
      const factors = pipeline.blend;
      const known = this._blendFactors;

      if (!known || known[0] !== factors.srcRgb || known[1] !== factors.dstRgb || known[2] !== factors.srcAlpha || known[3] !== factors.dstAlpha) {
        this._blendFactors = [factors.srcRgb, factors.dstRgb, factors.srcAlpha, factors.dstAlpha];
        gl.blendFuncSeparate(factors.srcRgb, factors.dstRgb, factors.srcAlpha, factors.dstAlpha);
        this.counters.stateChanges++;
      }
    }

    this.setColorMask(pipeline.colorMask);
    this.setScissor(pipeline.scissor);
  }

  /** Sets the scissor test and box (null: off), as a pipeline would; for a clear. */
  setScissor(scissor: { x: number; y: number; width: number; height: number } | null): void {
    const gl = this.gl;

    if (this._scissorEnabled !== !!scissor) {
      this._scissorEnabled = !!scissor;
      if (scissor) { gl.enable(gl.SCISSOR_TEST); } else { gl.disable(gl.SCISSOR_TEST); }
      this.counters.stateChanges++;
    }

    if (scissor) {
      const box = this._scissorBox;

      if (!box || box[0] !== scissor.x || box[1] !== scissor.y || box[2] !== scissor.width || box[3] !== scissor.height) {
        this._scissorBox = [scissor.x, scissor.y, scissor.width, scissor.height];
        gl.scissor(scissor.x, scissor.y, scissor.width, scissor.height);
        this.counters.stateChanges++;
      }
    }
  }

  /** Sets the colour mask, as a pipeline would; for a clear. */
  setColorMask(mask: readonly boolean[]): void {
    const known = this._colorMask;

    if (!known || known[0] !== mask[0] || known[1] !== mask[1] || known[2] !== mask[2] || known[3] !== mask[3]) {
      this._colorMask = [mask[0], mask[1], mask[2], mask[3]];
      this.gl.colorMask(mask[0], mask[1], mask[2], mask[3]);
      this.counters.stateChanges++;
    }
  }

  /** Forget a deleted object wherever the cache holds it, so a later object cannot be taken for it. */
  forgetProgram(program: WebGLProgram): void { if (this._program === program) { this._program = undefined; } }
  forgetVertexArray(vertexArray: WebGLVertexArrayObject): void { if (this._vertexArray === vertexArray) { this._vertexArray = undefined; } }
  forgetFramebuffer(framebuffer: WebGLFramebuffer): void { if (this._framebuffer === framebuffer) { this._framebuffer = undefined; } }

  forgetBuffer(buffer: WebGLBuffer): void {
    if (this._arrayBuffer === buffer) { this._arrayBuffer = undefined; }
    if (this._indexBufferOutsideVertexArray === buffer) { this._indexBufferOutsideVertexArray = undefined; }
  }

  forgetTexture(texture: WebGLTexture): void {
    this._units.forEach((bound, unit) => { if (bound === texture) { this._units[unit] = undefined; } });
  }

  /**
   * Compares the cache with what the context reports (RD-36's development flag), and describes each difference. Only
   * what the cache knows is compared. Costs a dozen `getParameter` calls.
   */
  validate(): string[] {
    const gl = this.gl;
    const problems: string[] = [];
    const differs = (what: string, known: unknown, actual: unknown) => { problems.push(`${what}: cache ${String(known)}, context ${String(actual)}`); };
    const same = (a: ArrayLike<unknown>, b: ArrayLike<unknown>) => a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

    if (this._program !== undefined && gl.getParameter(gl.CURRENT_PROGRAM) !== this._program) {
      differs('program', 'a program', 'another');
    }
    if (this._vertexArray !== undefined && gl.getParameter(gl.VERTEX_ARRAY_BINDING) !== this._vertexArray) {
      differs('vertex array', 'one', 'another');
    }
    if (this._arrayBuffer !== undefined && gl.getParameter(gl.ARRAY_BUFFER_BINDING) !== this._arrayBuffer) {
      differs('vertex buffer', 'one', 'another');
    }
    if (this._framebuffer !== undefined && gl.getParameter(gl.FRAMEBUFFER_BINDING) !== this._framebuffer) {
      differs('framebuffer', 'one', 'another');
    }
    if (this._viewport) {
      const actual = gl.getParameter(gl.VIEWPORT) as ArrayLike<number>;
      if (!actual || !same(this._viewport, actual)) { differs('viewport', this._viewport, actual); }
    }
    if (this._blendEnabled !== undefined && !!gl.isEnabled(gl.BLEND) !== this._blendEnabled) {
      differs('blend', this._blendEnabled, !this._blendEnabled);
    }
    if (this._blendEnabled && this._blendFactors) {
      const actual = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map((name) => gl.getParameter(name));
      if (!same(this._blendFactors, actual)) { differs('blend factors', this._blendFactors, actual); }
    }
    if (this._colorMask) {
      const actual = gl.getParameter(gl.COLOR_WRITEMASK) as ArrayLike<boolean>;
      if (!actual || !same(this._colorMask, actual)) { differs('colour mask', this._colorMask, actual); }
    }
    if (this._scissorEnabled !== undefined && !!gl.isEnabled(gl.SCISSOR_TEST) !== this._scissorEnabled) {
      differs('scissor test', this._scissorEnabled, !this._scissorEnabled);
    }
    if (this._scissorEnabled && this._scissorBox) {
      const actual = gl.getParameter(gl.SCISSOR_BOX) as ArrayLike<number>;
      if (!actual || !same(this._scissorBox, actual)) { differs('scissor box', this._scissorBox, actual); }
    }
    if (this._activeUnit !== undefined) {
      const actualUnit = gl.getParameter(gl.ACTIVE_TEXTURE);
      const expected = (gl as unknown as { [name: string]: number })['TEXTURE' + this._activeUnit];

      if (actualUnit !== expected) { differs('active texture unit', expected, actualUnit); }
      else if (this._units[this._activeUnit] !== undefined && gl.getParameter(gl.TEXTURE_BINDING_2D) !== this._units[this._activeUnit]) {
        differs(`texture on unit ${this._activeUnit}`, 'one', 'another');
      }
    }

    return problems;
  }
}
