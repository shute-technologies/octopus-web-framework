import type { OFDisposable } from '../framework/common/ofDisposable';
import { OFBuffer, OFRenderTarget, OFTexture } from './ofDeviceResources';
import type {
  OFBufferKind, OFBufferUsage, OFDeviceCaps, OFDeviceCounters, OFDeviceOptions, OFDrawCall, OFDrawMode, OFPipelineState,
  OFRawImage, OFScissorRect, OFTargetFormat, OFTextureParams
} from './ofDeviceTypes';
import { OFPipeline } from './ofPipeline';
import { OFProgram, OFProgramError } from './ofProgram';
import { createDeviceCounters, OFStateCacheV2 } from './ofStateCacheV2';
import { attributeGLType, layoutId, offsetsOf } from './ofVertexLayout';

interface OFTargetStackEntry { target: OFRenderTarget | null; framebuffer: WebGLFramebuffer | null; viewport: number[]; }

/**
 * The device (octopus 2, Doc/63 "Octopus 2"): a thin, explicit layer over WebGL2. GLSL ES 1.00 shaders compile in its
 * context (RD-42).
 *
 * Every draw names what it needs, so nothing is left bound from the last one; the state the device skips setting when
 * unchanged is in the cache of RD-36. A host that calls GL on the same context itself calls `invalidateState()` after.
 *
 * The device has no loop. The host calls `endFrame()` once its frame has drawn (RD-44), in the same task.
 */
export class OFDevice {
  readonly caps: OFDeviceCaps;
  readonly counters: OFDeviceCounters;

  private readonly _cache: OFStateCacheV2;
  private readonly _defaultPipeline: OFPipeline;
  private readonly _targetStack: OFTargetStackEntry[] = [];
  private readonly _frameEndListeners: Array<() => void> = [];
  private readonly _lostListeners: Array<() => void> = [];
  private readonly _restoredListeners: Array<() => void> = [];
  private _quadIndexBuffer: OFBuffer | null = null;
  private _currentTarget: OFRenderTarget | null = null;
  private _isLost = false;
  private _isDisposed = false;

  private readonly _onContextLost = (event: Event) => {
    event.preventDefault();
    this._isLost = true;
    this._cache.invalidate();
    this._quadIndexBuffer = null;
    this.emit(this._lostListeners);
  };

  private readonly _onContextRestored = () => {
    this._isLost = false;
    this._cache.invalidate();
    // A restored context has no extension enabled: enable the colour-buffer ones again, as the constructor did, before the host
    // makes its render targets again (2.0.1).
    OFDevice.enableColorBufferExtensions(this._gl);
    // An index buffer made while the context was lost is not on this context (2.0.1).
    this._quadIndexBuffer = null;
    // The programs of the lost context are gone with it; those disposed later no longer count down (2.0.1).
    this.counters.programs = 0;
    this._cache.generation++;
    this.emit(this._restoredListeners);
  };

  private static enableColorBufferExtensions(gl: WebGL2RenderingContext): boolean {
    return !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
  }

  /** Whether the context is lost: draws do nothing until `restored`. */
  get isLost(): boolean { return this._isLost; }
  get canvas(): HTMLCanvasElement { return this._canvas; }
  /** The canvas's drawing buffer size, in pixels. */
  get drawingBufferWidth(): number { return this._gl.drawingBufferWidth; }
  get drawingBufferHeight(): number { return this._gl.drawingBufferHeight; }
  /** The target draws go to: null is the canvas. */
  get currentTarget(): OFRenderTarget | null { return this._currentTarget; }
  /** How many targets `beginTarget()` opened and `endTarget()` has not closed. */
  get targetDepth(): number { return this._targetStack.length; }

  private constructor(private readonly _canvas: HTMLCanvasElement, private readonly _gl: WebGL2RenderingContext,
    private readonly _options: OFDeviceOptions) {
    this.counters = createDeviceCounters();
    this._cache = new OFStateCacheV2(_gl, this.counters);
    this._defaultPipeline = new OFPipeline(_gl, {});
    this.caps = {
      maxTextureUnits: (_gl.getParameter(_gl.MAX_TEXTURE_IMAGE_UNITS) as number) || 8,
      maxTextureSize: (_gl.getParameter(_gl.MAX_TEXTURE_SIZE) as number) || 2048,
      maxVertexAttribs: (_gl.getParameter(_gl.MAX_VERTEX_ATTRIBS) as number) || 8,
      halfFloatTargets: OFDevice.enableColorBufferExtensions(_gl)
    };

    _canvas.addEventListener('webglcontextlost', this._onContextLost as EventListener);
    _canvas.addEventListener('webglcontextrestored', this._onContextRestored);
  }

  /**
   * A device on `canvas`, in a WebGL2 context. `preserveDrawingBuffer` is false unless the options say so (RD-44).
   * Throws when the browser has no WebGL2 (RD-42).
   */
  static create(canvas: HTMLCanvasElement, options: OFDeviceOptions = {}): OFDevice {
    const attributes: WebGLContextAttributes = {
      alpha: options.alpha === true,
      preserveDrawingBuffer: options.preserveDrawingBuffer === true
    };

    if (options.antialias !== undefined) { attributes.antialias = options.antialias; }
    if (options.premultipliedAlpha !== undefined) { attributes.premultipliedAlpha = options.premultipliedAlpha; }
    if (options.powerPreference !== undefined) { attributes.powerPreference = options.powerPreference; }
    if (options.desynchronized !== undefined) { attributes.desynchronized = options.desynchronized; }

    const gl = canvas.getContext('webgl2', attributes) as WebGL2RenderingContext | null;

    if (!gl) { throw new Error('OFDevice.create: WebGL 2 is not available on this canvas.'); }

    return new OFDevice(canvas, gl, options);
  }

  createBuffer(kind: OFBufferKind, usage: OFBufferUsage, size: number): OFBuffer {
    return new OFBuffer(this._cache, kind, usage, size);
  }

  createTexture(source: TexImageSource | OFRawImage, params: OFTextureParams = {}): OFTexture {
    return OFTexture.create(this._cache, source, params);
  }

  createTarget(width: number, height: number, format: OFTargetFormat = 'rgba8'): OFRenderTarget {
    return OFRenderTarget.create(this._cache, this.caps, width, height, format);
  }

  /** The program, or an OFProgramError saying which stage failed, at which line, and why (RD-37). Never throws for a bad source. */
  createProgram(vertex: string, fragment: string): OFProgram | OFProgramError {
    return OFProgram.compile(this._cache, vertex, fragment);
  }

  /** Every error building the program would report, both stages' at once; empty when it builds. Keeps nothing. */
  checkProgram(vertex: string, fragment: string): OFProgramError[] {
    return OFProgram.check(this._cache, vertex, fragment);
  }

  /** Blend (a mode or explicit factors), colour mask and scissor, resolved once; draws name it. */
  pipeline(state: OFPipelineState = {}): OFPipeline {
    return new OFPipeline(this._gl, state);
  }

  /**
   * Makes `target` (null: the canvas) the draw target, with a viewport of its whole size, and remembers what it
   * replaces; `endTarget()` restores it. Nests. Nothing else is invalidated.
   */
  beginTarget(target: OFRenderTarget | null): void {
    const known = this._cache.viewport;

    this._targetStack.push({
      target: this._currentTarget,
      framebuffer: this._cache.framebuffer === undefined ? null : this._cache.framebuffer,
      viewport: known ? known.slice() : [0, 0, this._gl.drawingBufferWidth, this._gl.drawingBufferHeight]
    });

    this._currentTarget = target;
    this._cache.bindFramebuffer(target ? target.framebuffer : null);
    this._cache.setViewport(0, 0, target ? target.width : this._gl.drawingBufferWidth, target ? target.height : this._gl.drawingBufferHeight);
    this.counters.targetPasses++;
  }

  /** Restores the framebuffer and viewport the matching `beginTarget()` replaced. Does nothing when none is open. */
  endTarget(): void {
    const previous = this._targetStack.pop();

    if (!previous) { return; }

    this._currentTarget = previous.target;
    this._cache.bindFramebuffer(previous.framebuffer);
    this._cache.setViewport(previous.viewport[0], previous.viewport[1], previous.viewport[2], previous.viewport[3]);
  }

  setViewport(x: number, y: number, width: number, height: number): void {
    this._cache.setViewport(x, y, width, height);
  }

  /**
   * Clears the colour of the bound target to `color`, inside `scissor` (in pixels of the target) or, with none, all of it.
   * Only the channels the colour mask allows are written: the mask the last draw set, or `colorMask` when given, which is
   * set first. The scissor and the mask stay set as the clear left them, in the cache, until the next draw.
   */
  clear(color: readonly [number, number, number, number] | ArrayLike<number>, scissor: OFScissorRect | null = null,
    colorMask?: readonly [boolean, boolean, boolean, boolean]): void {
    if (this._isLost) { return; }

    if (colorMask) { this._cache.setColorMask(colorMask); }
    this._cache.setScissor(scissor);
    this._gl.clearColor(color[0], color[1], color[2], color[3]);
    this._gl.clear(this._gl.COLOR_BUFFER_BIT);
  }

  /** One draw, with everything it needs named in `call`; does nothing while the context is lost. */
  draw(call: OFDrawCall): void {
    if (this._isLost) { return; }

    const program = call.program;

    if (program.isDisposed) { throw new Error('OFDevice.draw: the program is disposed.'); }

    const gl = this._gl;
    const cache = this._cache;

    cache.useProgram(program.handle);
    cache.applyPipeline(call.pipeline || this._defaultPipeline);
    cache.bindVertexArray(this.vertexArrayFor(program, call));

    if (call.uniforms) {
      for (const name of Object.keys(call.uniforms)) { program.setUniform(name, call.uniforms[name]); }
    }

    if (call.textures) {
      let unit = 0;

      for (const name of Object.keys(call.textures)) {
        const source = call.textures[name];
        const texture = source === null ? null : (source instanceof OFTexture ? source : source.texture);

        cache.bindTexture(unit, texture ? texture.handle : null);
        program.setUniform(name, unit);
        unit++;
      }
    }

    const mode = OFDevice.modeOf(gl, call.mode);
    const first = call.first || 0;

    if (call.indexBuffer) {
      const is32 = call.indexType === 'uint32';

      gl.drawElements(mode, call.count, is32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, first * (is32 ? 4 : 2));
    } else {
      gl.drawArrays(mode, first, call.count);
    }

    this.counters.draws++;

    if (this._options.validateState) {
      const problems = cache.validate();

      if (problems.length > 0) { throw new Error(`OFDevice: the state cache differs from the context after a draw: ${problems.join('; ')}`); }
    }
  }

  /** Reads RGBA bytes of the bound target into `out` (at least `width * height * 4`). Rows run bottom-up. */
  readPixels(x: number, y: number, width: number, height: number, out: Uint8Array): void {
    if (this._isLost) { return; }

    if (out.length < width * height * 4) {
      throw new RangeError(`OFDevice.readPixels: ${out.length} bytes is too few for ${width} x ${height} pixels.`);
    }

    this._gl.readPixels(x, y, width, height, this._gl.RGBA, this._gl.UNSIGNED_BYTE, out);
  }

  /**
   * Sends the context's queued commands on (`gl.flush()`) without waiting for them, as `readPixels` would: what a host calls when it
   * stops drawing for a while, so its deletions and uploads are carried out (2.1.0). Does nothing while the context is lost.
   */
  flush(): void {
    if (this._isLost) { return; }

    this._gl.flush();
  }

  /** Calls `listener` when the context is lost or restored. Resources made before a loss are gone: the host makes them again. */
  on(event: 'lost' | 'restored', listener: () => void): OFDisposable {
    const listeners = event === 'lost' ? this._lostListeners : this._restoredListeners;

    listeners.push(listener);

    return { dispose: () => { const at = listeners.indexOf(listener); if (at >= 0) { listeners.splice(at, 1); } } };
  }

  /**
   * Calls `listener` when the host calls `endFrame()`: right after the frame's draw, in the same task (RD-44), so
   * pixels read here are the frame's with no preserved drawing buffer.
   */
  onFrameEnd(listener: () => void): OFDisposable {
    this._frameEndListeners.push(listener);

    return { dispose: () => { const at = this._frameEndListeners.indexOf(listener); if (at >= 0) { this._frameEndListeners.splice(at, 1); } } };
  }

  /** The host's frame is drawn: runs the `onFrameEnd` listeners in order. One that throws does not stop the rest; the first error is thrown last. */
  endFrame(): void {
    let failure: unknown;
    let failed = false;

    for (const listener of this._frameEndListeners.slice()) {
      if (this._frameEndListeners.indexOf(listener) < 0) { continue; }

      try { listener(); } catch (error) {
        if (!failed) { failed = true; failure = error; }
      }
    }

    if (failed) { throw failure; }
  }

  /** The index buffer shared by every quad draw: `OFQuadBatch.maxQuads` quads of 16-bit indices, made on first use. */
  quadIndexBuffer(): OFBuffer {
    if (!this._quadIndexBuffer || this._quadIndexBuffer.isDisposed) {
      const quadCount = 16384;
      const indices = new Uint16Array(quadCount * 6);

      for (let quad = 0, at = 0; quad < quadCount; quad++, at += 6) {
        const first = quad * 4;

        indices[at] = first;
        indices[at + 1] = first + 1;
        indices[at + 2] = first + 2;
        indices[at + 3] = first + 2;
        indices[at + 4] = first + 1;
        indices[at + 5] = first + 3;
      }

      this._quadIndexBuffer = this.createBuffer('index', 'static', indices.byteLength);
      this._quadIndexBuffer.write(indices);
    }

    return this._quadIndexBuffer;
  }

  /** Forgets the state cache: for a host that used the context's GL itself. The next draw sets everything again. */
  invalidateState(): void {
    this._cache.invalidate();
  }

  /** Stops listening to the canvas and deletes what the device made itself. Resources made with it are disposed by their owners. */
  dispose(): void {
    if (this._isDisposed) { return; }

    this._isDisposed = true;
    this._canvas.removeEventListener('webglcontextlost', this._onContextLost as EventListener);
    this._canvas.removeEventListener('webglcontextrestored', this._onContextRestored);

    if (this._quadIndexBuffer) { this._quadIndexBuffer.dispose(); }

    this._quadIndexBuffer = null;
    this._frameEndListeners.length = 0;
    this._lostListeners.length = 0;
    this._restoredListeners.length = 0;
  }

  private emit(listeners: Array<() => void>): void {
    for (const listener of listeners.slice()) { listener(); }
  }

  private static modeOf(gl: WebGL2RenderingContext, mode: OFDrawMode | undefined): number {
    switch (mode) {
      case 'triangle-strip': return gl.TRIANGLE_STRIP;
      case 'triangle-fan': return gl.TRIANGLE_FAN;
      case 'lines': return gl.LINES;
      case 'line-strip': return gl.LINE_STRIP;
      case 'line-loop': return gl.LINE_LOOP;
      case 'points': return gl.POINTS;
      default: return gl.TRIANGLES;
    }
  }

  /** The vertex array of this program, layout and buffers: made on first use (RD-36), then reused. */
  private vertexArrayFor(program: OFProgram, call: OFDrawCall): WebGLVertexArrayObject | null {
    const key = `${layoutId(call.layout)}:${call.vertexBuffer.id}:${call.indexBuffer ? call.indexBuffer.id : 0}`;
    const known = program.vertexArrays.get(key);

    if (known) { return known.vao; }

    const gl = this._gl;
    const cache = this._cache;
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    const offsets = offsetsOf(call.layout);

    cache.bindVertexArray(vao);
    cache.bindBuffer('vertex', call.vertexBuffer.handle);

    call.layout.attributes.forEach((attribute, index) => {
      const input = program.attributes.get(attribute.name);

      // An attribute the program does not read (or optimised away) is skipped.
      if (!input) { return; }

      gl.enableVertexAttribArray(input.location);
      gl.vertexAttribPointer(input.location, attribute.size, attributeGLType(gl, attribute.type), attribute.normalized,
        call.layout.stride, offsets[index]);
    });

    if (call.indexBuffer) { cache.bindIndexBufferInVertexArray(call.indexBuffer.handle); }

    program.vertexArrays.set(key, { vao, vertexBuffer: call.vertexBuffer, indexBuffer: call.indexBuffer || null });
    call.vertexBuffer.dependents.add(program);
    if (call.indexBuffer) { call.indexBuffer.dependents.add(program); }

    return vao;
  }
}
