import { OFEnumBlendMode } from '../framework/core/render/shader/ofEnumBlendMode';
import type { OFBlendFactors, OFPipelineState, OFScissorRect } from './ofDeviceTypes';

/**
 * Blend, colour mask and scissor, resolved to GL values (RD-36). Made by `OFDevice.pipeline()`, immutable, and shared
 * by every draw that names it. The device applies only the parts that differ from what it set last.
 */
export class OFPipeline {
  /** False for Replace, which draws with BLEND off; the factors are then not used. */
  readonly blendEnabled: boolean;
  readonly blend: Readonly<OFBlendFactors>;
  readonly colorMask: readonly [boolean, boolean, boolean, boolean];
  readonly scissor: Readonly<OFScissorRect> | null;

  constructor(gl: WebGL2RenderingContext, state: OFPipelineState) {
    const blend = state.blend === undefined ? OFEnumBlendMode.Replace : state.blend;
    const resolved = OFPipeline.resolveBlend(gl, blend);

    this.blendEnabled = resolved !== null;
    this.blend = Object.freeze(resolved || { srcRgb: gl.ONE, dstRgb: gl.ZERO, srcAlpha: gl.ONE, dstAlpha: gl.ZERO });

    const mask = state.colorMask || [true, true, true, true];
    this.colorMask = Object.freeze([!!mask[0], !!mask[1], !!mask[2], !!mask[3]]) as OFPipeline['colorMask'];

    const scissor = state.scissor;
    this.scissor = scissor ? Object.freeze({ x: scissor.x, y: scissor.y, width: scissor.width, height: scissor.height }) : null;
  }

  /**
   * The factors of a blend mode, or null for Replace. Alpha is the separate form in a target and on the canvas alike:
   * one blendFunc would also blend the alpha channel (a² + dA(1-a)), wrong for a transparent target.
   */
  private static resolveBlend(gl: WebGL2RenderingContext, blend: OFEnumBlendMode | OFBlendFactors): OFBlendFactors | null {
    if (typeof blend === 'object') {
      return { srcRgb: blend.srcRgb, dstRgb: blend.dstRgb, srcAlpha: blend.srcAlpha, dstAlpha: blend.dstAlpha };
    }

    switch (blend) {
      case OFEnumBlendMode.Replace:
        return null;
      case OFEnumBlendMode.Premultiplied:
        return { srcRgb: gl.ONE, dstRgb: gl.ONE_MINUS_SRC_ALPHA, srcAlpha: gl.ONE, dstAlpha: gl.ONE_MINUS_SRC_ALPHA };
      case OFEnumBlendMode.Additive:
        return { srcRgb: gl.SRC_ALPHA, dstRgb: gl.ONE, srcAlpha: gl.ONE, dstAlpha: gl.ONE_MINUS_SRC_ALPHA };
      case OFEnumBlendMode.Multiply:
        return { srcRgb: gl.DST_COLOR, dstRgb: gl.ONE_MINUS_SRC_ALPHA, srcAlpha: gl.ONE, dstAlpha: gl.ONE_MINUS_SRC_ALPHA };
      case OFEnumBlendMode.Screen:
        return { srcRgb: gl.ONE, dstRgb: gl.ONE_MINUS_SRC_COLOR, srcAlpha: gl.ONE, dstAlpha: gl.ONE_MINUS_SRC_ALPHA };
      default:
        return { srcRgb: gl.SRC_ALPHA, dstRgb: gl.ONE_MINUS_SRC_ALPHA, srcAlpha: gl.ONE, dstAlpha: gl.ONE_MINUS_SRC_ALPHA };
    }
  }
}
