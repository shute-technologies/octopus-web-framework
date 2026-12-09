import type { OFStateCacheV2 } from './ofStateCacheV2';
import type { OFProgram } from './ofProgram';
import type {
  OFBufferKind, OFBufferUsage, OFDeviceCaps, OFRawImage, OFTargetFormat, OFTextureMinFilter, OFTextureParams, OFTextureWrap
} from './ofDeviceTypes';

let nextBufferId = 1;

/**
 * A GPU buffer of a fixed size that grows on request (RD-39). Made by `OFDevice.createBuffer`. A vertex buffer binds
 * through the state cache; an index buffer binds with no vertex array bound, so an upload cannot change the element
 * array of one.
 */
export class OFBuffer {
  /** @internal A number that names the buffer in a vertex array's key. */
  readonly id = nextBufferId++;
  /** @internal The programs that made a vertex array naming this buffer. */
  readonly dependents = new Set<OFProgram>();

  private _handle: WebGLBuffer | null;
  private _byteLength: number;

  get handle(): WebGLBuffer | null { return this._handle; }
  get byteLength(): number { return this._byteLength; }
  get isDisposed(): boolean { return this._handle === null; }

  constructor(private readonly _cache: OFStateCacheV2, readonly kind: OFBufferKind, readonly usage: OFBufferUsage, byteLength: number) {
    this._handle = _cache.gl.createBuffer();
    this._byteLength = 0;
    this.allocate(byteLength);
  }

  /** Copies `data` in at `byteOffset`. Throws RangeError when it does not fit: grow() first. */
  write(data: ArrayBufferView, byteOffset = 0): void {
    if (byteOffset + data.byteLength > this._byteLength) {
      throw new RangeError(`OFBuffer.write: ${byteOffset + data.byteLength} bytes do not fit in a buffer of ${this._byteLength}.`);
    }

    const gl = this._cache.gl;

    this.bind();
    gl.bufferSubData(this.target(), byteOffset, data);
  }

  /**
   * Makes the buffer at least `minBytes` big, at least twice its size when it has to grow. The contents are discarded,
   * as a new allocation's are; the vertex arrays that name the buffer stay valid.
   */
  grow(minBytes: number): void {
    if (minBytes <= this._byteLength) { return; }

    this.allocate(Math.max(minBytes, this._byteLength * 2));
  }

  /**
   * Replaces the contents with `data`, reallocating the buffer at exactly its size (bufferData). The vertex arrays that
   * name the buffer stay valid.
   */
  setData(data: ArrayBufferView): void {
    const gl = this._cache.gl;

    this.bind();
    gl.bufferData(this.target(), data, this.usage === 'static' ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
    this._byteLength = data.byteLength;
  }

  /** Deletes the buffer and the vertex arrays that name it. Calling it again does nothing. */
  dispose(): void {
    if (!this._handle) { return; }

    this.dependents.forEach((program) => program.dropVertexArraysOf(this));
    this.dependents.clear();
    this._cache.forgetBuffer(this._handle);
    this._cache.gl.deleteBuffer(this._handle);
    this._handle = null;
  }

  private target(): number {
    return this.kind === 'vertex' ? this._cache.gl.ARRAY_BUFFER : this._cache.gl.ELEMENT_ARRAY_BUFFER;
  }

  private bind(): void {
    this._cache.bindBuffer(this.kind, this._handle);
  }

  private allocate(byteLength: number): void {
    const gl = this._cache.gl;

    this.bind();
    gl.bufferData(this.target(), byteLength, this.usage === 'static' ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
    this._byteLength = byteLength;
  }
}

/** The pixel size of an image, canvas, video or bitmap. */
function sizeOf(source: TexImageSource): { width: number; height: number } {
  const any = source as unknown as { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number; width: number; height: number };

  return {
    width: any.naturalWidth || any.videoWidth || any.width,
    height: any.naturalHeight || any.videoHeight || any.height
  };
}

/**
 * A 2D texture (RD-38). Its parameters are the ones asked for, and the pixel-store state (flip, premultiply) is set for
 * the upload and put back by octopus: a caller never touches it. A texture binds on unit 0 while it is made or uploaded,
 * through the state cache. Made by `OFDevice.createTexture`.
 */
export class OFTexture {
  private _handle: WebGLTexture | null;
  private _width: number;
  private _height: number;

  get handle(): WebGLTexture | null { return this._handle; }
  get isDisposed(): boolean { return this._handle === null; }
  get width(): number { return this._width; }
  get height(): number { return this._height; }

  constructor(private readonly _cache: OFStateCacheV2, handle: WebGLTexture | null, width: number, height: number) {
    this._handle = handle;
    this._width = width;
    this._height = height;
  }

  static create(cache: OFStateCacheV2, source: TexImageSource | OFRawImage, params: OFTextureParams): OFTexture {
    const texture = new OFTexture(cache, cache.gl.createTexture(), 0, 0);

    texture.upload(source, params);

    return texture;
  }

  /**
   * Uploads `source` again, at its own size, with `params` (RD-38): a canvas redrawn (Text re-rasterises), or an image's
   * parameters changed. The pixel-store state is set for the upload and put back.
   */
  upload(source: TexImageSource | OFRawImage, params: OFTextureParams = {}): void {
    if (!this._handle) { return; }

    const cache = this._cache;
    const gl = cache.gl;
    // ImageData has `data` too, and its bytes are the RGBA8 an OFRawImage holds.
    const isRaw = (source as OFRawImage).data !== undefined;
    const size = isRaw ? { width: (source as OFRawImage).width, height: (source as OFRawImage).height } : sizeOf(source as TexImageSource);
    const flipY = !!params.flipY;
    const premultiply = !!params.premultiply;
    const previousFlip = !!gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    const previousPremultiply = !!gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);

    cache.bindTexture(0, this._handle);

    if (previousFlip !== flipY) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY); }
    if (previousPremultiply !== premultiply) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply); }

    if (isRaw) {
      const raw = source as OFRawImage;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, raw.width, raw.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, raw.data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    }

    if (previousFlip !== flipY) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, previousFlip); }
    if (previousPremultiply !== premultiply) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, previousPremultiply); }

    this._width = size.width;
    this._height = size.height;

    if (OFTexture.applyParams(gl, params)) { gl.generateMipmap(gl.TEXTURE_2D); }
  }

  /** Sets the filter and wrap parameters again, without uploading; generates mipmaps when the new ones minify through them. */
  setParams(params: OFTextureParams): void {
    if (!this._handle) { return; }

    this._cache.bindTexture(0, this._handle);

    if (OFTexture.applyParams(this._cache.gl, params)) { this._cache.gl.generateMipmap(this._cache.gl.TEXTURE_2D); }
  }

  /**
   * Sets the filter and wrap parameters of the texture bound to TEXTURE_2D, and says whether they minify through
   * mipmaps (the caller then generates them).
   */
  // tslint:disable-next-line: cyclomatic-complexity
  static applyParams(gl: WebGL2RenderingContext, params: OFTextureParams): boolean {
    const wrapOf = (wrap: OFTextureWrap | undefined) => wrap === 'repeat' ? gl.REPEAT : (wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
    const filter = params.filter || 'linear';
    const minFilter: OFTextureMinFilter = params.minFilter
      || (params.mipmaps ? (filter === 'nearest' ? 'nearest-mipmap-nearest' : 'linear-mipmap-linear') : filter);
    const magFilter = params.magFilter || filter;
    let min: number;

    switch (minFilter) {
      case 'nearest': min = gl.NEAREST; break;
      case 'nearest-mipmap-nearest': min = gl.NEAREST_MIPMAP_NEAREST; break;
      case 'linear-mipmap-nearest': min = gl.LINEAR_MIPMAP_NEAREST; break;
      case 'nearest-mipmap-linear': min = gl.NEAREST_MIPMAP_LINEAR; break;
      case 'linear-mipmap-linear': min = gl.LINEAR_MIPMAP_LINEAR; break;
      default: min = gl.LINEAR; break;
    }

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter === 'nearest' ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapOf(params.wrapS || params.wrap));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapOf(params.wrapT || params.wrap));

    return minFilter.indexOf('mipmap') >= 0;
  }

  /** @internal A render target's texture takes its new size. */
  resized(width: number, height: number): void {
    this._width = width;
    this._height = height;
  }

  /** Deletes the texture. Calling it again does nothing. */
  dispose(): void {
    if (!this._handle) { return; }

    this._cache.forgetTexture(this._handle);
    this._cache.gl.deleteTexture(this._handle);
    this._handle = null;
  }
}

/**
 * A framebuffer with one colour texture, to draw into with `OFDevice.beginTarget` and then sample (RD-36). The texture
 * is linear and clamped with no mipmaps. Rows run bottom-up, as in any framebuffer. Made by `OFDevice.createTarget`.
 */
export class OFRenderTarget {
  private _framebuffer: WebGLFramebuffer | null;

  get framebuffer(): WebGLFramebuffer | null { return this._framebuffer; }
  get isDisposed(): boolean { return this._framebuffer === null; }

  private _width: number;
  private _height: number;

  get width(): number { return this._width; }
  get height(): number { return this._height; }

  private constructor(private readonly _cache: OFStateCacheV2, framebuffer: WebGLFramebuffer | null, readonly texture: OFTexture,
    width: number, height: number, readonly format: OFTargetFormat) {
    this._framebuffer = framebuffer;
    this._width = width;
    this._height = height;
  }

  /**
   * 'half-float' where the context can render to it, else 'rgba8': `format` says which. Sizes are floored, and at least
   * 1. Throws when the framebuffer is not complete. Leaves the framebuffer binding as it was.
   */
  static create(cache: OFStateCacheV2, caps: OFDeviceCaps, width: number, height: number, format: OFTargetFormat): OFRenderTarget {
    const gl = cache.gl;
    const actual: OFTargetFormat = format === 'half-float' && caps.halfFloatTargets ? 'half-float' : 'rgba8';
    const previous = cache.framebuffer;
    const handle = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    const w = OFRenderTarget.sizeOf(width);
    const h = OFRenderTarget.sizeOf(height);

    cache.bindTexture(0, handle);
    OFRenderTarget.allocate(gl, actual, w, h);
    OFTexture.applyParams(gl, {});

    cache.bindFramebuffer(framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, handle, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

    cache.bindFramebuffer(previous === undefined ? null : previous);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      cache.forgetFramebuffer(framebuffer as WebGLFramebuffer);
      gl.deleteFramebuffer(framebuffer);
      cache.forgetTexture(handle as WebGLTexture);
      gl.deleteTexture(handle);
      throw new Error(`OFDevice.createTarget: the framebuffer is not complete (${String(status)}).`);
    }

    return new OFRenderTarget(cache, framebuffer, new OFTexture(cache, handle, w, h), w, h, actual);
  }

  private static sizeOf(size: number): number { return Math.max(1, Math.floor(size)); }

  private static allocate(gl: WebGL2RenderingContext, format: OFTargetFormat, width: number, height: number): void {
    if (format === 'half-float') {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }

  /** Reallocates the texture at a new size (floored, at least 1); the same size does nothing. The contents are lost. */
  resize(width: number, height: number): void {
    const w = OFRenderTarget.sizeOf(width);
    const h = OFRenderTarget.sizeOf(height);

    if (!this._framebuffer || (w === this._width && h === this._height)) { return; }

    this._cache.bindTexture(0, this.texture.handle);
    OFRenderTarget.allocate(this._cache.gl, this.format, w, h);
    this._width = w;
    this._height = h;
    this.texture.resized(w, h);
  }

  /** Deletes the framebuffer and its texture. Calling it again does nothing. */
  dispose(): void {
    if (!this._framebuffer) { return; }

    this._cache.forgetFramebuffer(this._framebuffer);
    this._cache.gl.deleteFramebuffer(this._framebuffer);
    this._framebuffer = null;
    this.texture.dispose();
  }
}
