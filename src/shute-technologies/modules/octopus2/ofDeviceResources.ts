import type { OFStateCacheV2 } from './ofStateCacheV2';
import type { OFProgram } from './ofProgram';
import type { OFBufferKind, OFBufferUsage, OFDeviceCaps, OFRawImage, OFTargetFormat, OFTextureParams } from './ofDeviceTypes';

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
 * the upload and put back by octopus: a caller never touches it. A texture binds on unit 0 while it is made, through the
 * state cache. Made by `OFDevice.createTexture`.
 */
export class OFTexture {
  private _handle: WebGLTexture | null;

  get handle(): WebGLTexture | null { return this._handle; }
  get isDisposed(): boolean { return this._handle === null; }

  constructor(private readonly _cache: OFStateCacheV2, handle: WebGLTexture | null, readonly width: number, readonly height: number) {
    this._handle = handle;
  }

  static create(cache: OFStateCacheV2, source: TexImageSource | OFRawImage, params: OFTextureParams): OFTexture {
    const gl = cache.gl;
    // ImageData has `data` too, and its bytes are the RGBA8 an OFRawImage holds.
    const isRaw = (source as OFRawImage).data !== undefined;
    const size = isRaw ? { width: (source as OFRawImage).width, height: (source as OFRawImage).height } : sizeOf(source as TexImageSource);
    const handle = gl.createTexture();
    const texture = new OFTexture(cache, handle, size.width, size.height);
    const flipY = !!params.flipY;
    const premultiply = !!params.premultiply;
    const previousFlip = !!gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    const previousPremultiply = !!gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);

    cache.bindTexture(0, handle);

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

    OFTexture.applyParams(gl, params);

    if (params.mipmaps) { gl.generateMipmap(gl.TEXTURE_2D); }

    return texture;
  }

  /** The filter and wrap parameters of the texture bound to TEXTURE_2D. */
  static applyParams(gl: WebGL2RenderingContext, params: OFTextureParams): void {
    const nearest = params.filter === 'nearest';
    const wrap = params.wrap === 'repeat' ? gl.REPEAT : (params.wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
    const minFilter = params.mipmaps
      ? (nearest ? gl.NEAREST_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR)
      : (nearest ? gl.NEAREST : gl.LINEAR);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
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
export class OFDeviceRenderTarget {
  private _framebuffer: WebGLFramebuffer | null;

  get framebuffer(): WebGLFramebuffer | null { return this._framebuffer; }
  get isDisposed(): boolean { return this._framebuffer === null; }

  private constructor(private readonly _cache: OFStateCacheV2, framebuffer: WebGLFramebuffer | null, readonly texture: OFTexture,
    readonly width: number, readonly height: number, readonly format: OFTargetFormat) {
    this._framebuffer = framebuffer;
  }

  /**
   * 'half-float' where the context can render to it, else 'rgba8': `format` says which. Throws when the framebuffer is
   * not complete. Leaves the framebuffer binding as it was.
   */
  static create(cache: OFStateCacheV2, caps: OFDeviceCaps, width: number, height: number, format: OFTargetFormat): OFDeviceRenderTarget {
    const gl = cache.gl;
    const actual: OFTargetFormat = format === 'half-float' && caps.halfFloatTargets ? 'half-float' : 'rgba8';
    const previous = cache.framebuffer;
    const handle = gl.createTexture();
    const framebuffer = gl.createFramebuffer();

    cache.bindTexture(0, handle);
    if (actual === 'half-float') {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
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

    return new OFDeviceRenderTarget(cache, framebuffer, new OFTexture(cache, handle, width, height), width, height, actual);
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
