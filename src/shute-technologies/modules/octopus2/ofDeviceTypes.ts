import { OFEnumBlendMode } from '../framework/core/render/shader/ofEnumBlendMode';
import type { OFBuffer, OFTexture, OFRenderTarget } from './ofDeviceResources';
import type { OFProgram } from './ofProgram';
import type { OFPipeline } from './ofPipeline';

/*
 * The types of the device API (octopus 2, Doc/63 "Octopus 2"): the package's GPU layer since 2.0, when the old
 * OFGraphicDevice and the framework were removed.
 */

/** What `OFDevice.create` takes. */
export interface OFDeviceOptions {
  /** Whether the canvas has an alpha channel. Default false. */
  alpha?: boolean;
  antialias?: boolean;
  /** Default false (RD-44): read pixels in an onFrameEnd() listener, in the task that drew. */
  preserveDrawingBuffer?: boolean;
  premultipliedAlpha?: boolean;
  powerPreference?: 'default' | 'low-power' | 'high-performance';
  /** A low-latency canvas, decoupled from the page's compositing where the browser has it. Default: the browser's. */
  desynchronized?: boolean;
  /**
   * A development flag (RD-36): after every draw the cache is compared with what `getParameter` reports, and a draw
   * that finds a difference throws. Costs a dozen queries a draw; leave it off in a release.
   */
  validateState?: boolean;
}

/** What the context offers, probed once at creation. */
export interface OFDeviceCaps {
  readonly maxTextureUnits: number;
  readonly maxTextureSize: number;
  readonly maxVertexAttribs: number;
  /** Whether a half-float render target can be drawn into (EXT_color_buffer_half_float or EXT_color_buffer_float). */
  readonly halfFloatTargets: boolean;
}

/** Work the device did, for the stats panel and for tests (RD-34). `reset()` zeroes the counts of work, not `programs`. */
export interface OFDeviceCounters {
  /** drawElements and drawArrays calls. */
  draws: number;
  /** Buffer, vertex array, texture and framebuffer binds actually issued: a bind the cache skipped is not counted. */
  binds: number;
  /** The texture binds among `binds`. */
  textureBinds: number;
  /** Program, pipeline, viewport and active-texture-unit changes actually issued. */
  stateChanges: number;
  /** beginTarget() calls. */
  targetPasses: number;
  /** Programs alive now: made and not disposed. Not zeroed by `reset()`. */
  programs: number;
  reset(): void;
}

export type OFBufferKind = 'vertex' | 'index';
export type OFBufferUsage = 'static' | 'dynamic';
export type OFTargetFormat = 'rgba8' | 'half-float';

/** Pixels from memory: RGBA, 8 bits a channel, `width * height * 4` bytes (null allocates an empty texture). */
export interface OFRawImage {
  width: number;
  height: number;
  data: ArrayBufferView | null;
}

export type OFTextureFilter = 'nearest' | 'linear';
export type OFTextureMinFilter = OFTextureFilter
  | 'nearest-mipmap-nearest' | 'linear-mipmap-nearest' | 'nearest-mipmap-linear' | 'linear-mipmap-linear';
export type OFTextureWrap = 'clamp' | 'repeat' | 'mirror';

/**
 * How a texture is made (RD-38). Every field is optional.
 * `premultiply` and `flipY` default to false, so an image's pixels reach the shader as the file holds them.
 *
 * `filter`, `wrap` and `mipmaps` are the short form; `minFilter`, `magFilter`, `wrapS` and `wrapT` name one parameter
 * each and win over it. A mipmap `minFilter` generates mipmaps whatever `mipmaps` says. Octopus does not change what is
 * asked for: a non-power-of-two texture may repeat and mipmap on WebGL2, and a host that wants WebGL 1's rules applies them.
 */
export interface OFTextureParams {
  /** Magnification and minification. Default 'linear'. */
  filter?: OFTextureFilter;
  /** Default 'clamp'. */
  wrap?: OFTextureWrap;
  /** Generate mipmaps, and minify through them (nearest-mipmap-nearest or linear-mipmap-linear). Default false. */
  mipmaps?: boolean;
  minFilter?: OFTextureMinFilter;
  magFilter?: OFTextureFilter;
  wrapS?: OFTextureWrap;
  wrapT?: OFTextureWrap;
  premultiply?: boolean;
  flipY?: boolean;
}

/** Explicit blend factors, as GL constants: `gl.SRC_ALPHA` and the like. */
export interface OFBlendFactors {
  srcRgb: number;
  dstRgb: number;
  srcAlpha: number;
  dstAlpha: number;
}

export interface OFScissorRect { x: number; y: number; width: number; height: number; }

/** What `OFDevice.pipeline` takes (RD-36). Every field is optional: no blending, every channel written, no scissor. */
export interface OFPipelineState {
  /** A blend mode of the old enum, or explicit factors. Replace (the default) leaves blending off. */
  blend?: OFEnumBlendMode | OFBlendFactors;
  /** Which of red, green, blue and alpha draws write. Default all four. */
  colorMask?: readonly [boolean, boolean, boolean, boolean];
  /** In pixels of the bound target; null or absent is no scissor. */
  scissor?: OFScissorRect | null;
}

export type OFAttributeType = 'float' | 'byte' | 'ubyte' | 'short' | 'ushort';

/** One vertex attribute in a layout. `size` is the component count, 1 to 4. */
export interface OFVertexAttribute {
  name: string;
  size: 1 | 2 | 3 | 4;
  type: OFAttributeType;
  normalized: boolean;
}

/**
 * How one vertex lies in a vertex buffer (RD-39): its attributes in order, packed with no gaps, and the bytes between
 * one vertex and the next. Offsets follow from the order and the types. A layout object is shared by every draw that
 * uses it: do not change it after its first draw.
 */
export interface OFVertexLayout {
  attributes: readonly OFVertexAttribute[];
  stride: number;
}

export type OFUniformValue = number | boolean | ArrayLike<number>;

export type OFDrawMode = 'triangles' | 'triangle-strip' | 'triangle-fan' | 'lines' | 'line-strip' | 'line-loop' | 'points';

/** What `OFDevice.draw` takes: everything one draw needs, so nothing is left bound from the last one. */
export interface OFDrawCall {
  program: OFProgram;
  /** Default: the device's own, from `pipeline({})`. */
  pipeline?: OFPipeline;
  vertexBuffer: OFBuffer;
  /** With one, `count` and `first` count indices; without, vertices. */
  indexBuffer?: OFBuffer;
  /** 'uint16' unless the index buffer holds 32-bit indices. */
  indexType?: 'uint16' | 'uint32';
  layout: OFVertexLayout;
  /** Samplers by uniform name, each on its own unit, in this object's order. Null binds no texture on that unit. */
  textures?: { [samplerName: string]: OFTexture | OFRenderTarget | null };
  /** Uniforms by name. A name the program does not declare is ignored; a value equal to the last one sent is not sent. */
  uniforms?: { [name: string]: OFUniformValue };
  /** Default 'triangles'. */
  mode?: OFDrawMode;
  /** The first index or vertex. Default 0. */
  first?: number;
  /** How many indices or vertices. */
  count: number;
}
