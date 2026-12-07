import { OFEnumBlendMode } from '../framework/core/render/shader/ofEnumBlendMode';
import type { OFBuffer, OFTexture, OFDeviceRenderTarget } from './ofDeviceResources';
import type { OFProgram } from './ofProgram';
import type { OFPipeline } from './ofPipeline';

/*
 * The types of the new device API (octopus 1.8, Doc/63 "Octopus 2"). It sits beside the old OFGraphicDevice and
 * the framework; nothing here changes what they do.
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

/** Work the device did, for the stats panel and for tests. `reset()` zeroes the four counts. */
export interface OFDeviceCounters {
  /** drawElements and drawArrays calls. */
  draws: number;
  /** Buffer, vertex array, texture and framebuffer binds actually issued: a bind the cache skipped is not counted. */
  binds: number;
  /** Program, pipeline, viewport and active-texture-unit changes actually issued. */
  stateChanges: number;
  /** beginTarget() calls. */
  targetPasses: number;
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

/**
 * How a texture is made (RD-38). Every field is optional.
 * `premultiply` and `flipY` default to false, so an image's pixels reach the shader as the file holds them.
 */
export interface OFTextureParams {
  /** Magnification and minification. Default 'linear'. */
  filter?: 'nearest' | 'linear';
  /** Default 'clamp'. */
  wrap?: 'clamp' | 'repeat' | 'mirror';
  /** Generate mipmaps, and minify through them. Default false. */
  mipmaps?: boolean;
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

export type OFDrawMode = 'triangles' | 'triangle-strip' | 'lines' | 'line-strip' | 'points';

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
  /** Samplers by uniform name, each on its own unit, in this object's order. */
  textures?: { [samplerName: string]: OFTexture | OFDeviceRenderTarget };
  /** Uniforms by name. A name the program does not declare is ignored; a value equal to the last one sent is not sent. */
  uniforms?: { [name: string]: OFUniformValue };
  /** Default 'triangles'. */
  mode?: OFDrawMode;
  /** The first index or vertex. Default 0. */
  first?: number;
  /** How many indices or vertices. */
  count: number;
}
