import { OFConsole } from "./ofConsole";
import { OFTranslations } from "../settings/ofTranslations";

export interface GLHCompileShaderResult {
  shader: WebGLShader;
  hasErrors: boolean;
  errorMessage: string;
}

export interface GLHLinkShaderProgramResult {
  shaderProgram: WebGLProgram;
  hasErrors: boolean;
  errorMessage: string;
}

/** A step of OFGLHelper.buildProgram(): compiling the vertex shader, the fragment shader, or linking the program. */
export type GLHShaderBuildStage = 'vertex' | 'fragment' | 'link';

/** What OFGLHelper.buildProgram() (and OFShaderFactory.buildProgram(), OFShaderAbstract.updateShader()) return. */
export interface GLHBuildProgramResult {
  /** The linked program; null when a step failed, and then nothing the build created is left allocated. */
  shaderProgram: WebGLProgram | null;
  hasErrors: boolean;
  /** The info log of the step that failed (both shaders' logs, one per line, when both failed); null on success. */
  errorMessage: string | null;
  /** The first step that failed; null on success. */
  failedStage: GLHShaderBuildStage | null;
}

export class OFGLHelper {

  static compileShader (graphicContext: WebGLRenderingContext , shaderSource: string, shaderType: number): WebGLShader {
    const _GL = graphicContext;
    let shaderSourceObject: WebGLShader;

    switch (shaderType) {
      case _GL.VERTEX_SHADER:
        shaderSourceObject = _GL.createShader(_GL.VERTEX_SHADER);
        break;
      case _GL.FRAGMENT_SHADER:
        shaderSourceObject = _GL.createShader(_GL.FRAGMENT_SHADER);
        break;
    }

    // Bind the source to a shader object
    _GL.shaderSource(shaderSourceObject, shaderSource);
    // Compile the shader program
    _GL.compileShader(shaderSourceObject);
    // See if it compiled successfully
    if (!_GL.getShaderParameter(shaderSourceObject, _GL.COMPILE_STATUS)) {
      OFConsole.error(OFGLHelper, OFTranslations.Framework.GLHelper.compileShader,
        _GL.getShaderInfoLog(shaderSourceObject));
      // The caller gets null, so nothing else could ever delete it.
      _GL.deleteShader(shaderSourceObject);
      return null;
    }

    return shaderSourceObject;
  }

  static compileShaderWithResults (graphicContext: WebGLRenderingContext, shaderSource: string,
    shaderType: number): GLHCompileShaderResult {

    const _GL = graphicContext;
    let shaderSourceObject: WebGLShader;
    let errorsMessage: string = null;

    switch (shaderType) {
      case _GL.VERTEX_SHADER:
        shaderSourceObject = _GL.createShader(_GL.VERTEX_SHADER);
        break;
      case _GL.FRAGMENT_SHADER:
        shaderSourceObject = _GL.createShader(_GL.FRAGMENT_SHADER);
        break;
    }

    // Bind the source to a shader object
    _GL.shaderSource(shaderSourceObject, shaderSource);
    // Compile the shader program
    _GL.compileShader(shaderSourceObject);

    // See if it compiled successfully
    if (!_GL.getShaderParameter(shaderSourceObject, _GL.COMPILE_STATUS)) {
      errorsMessage = _GL.getShaderInfoLog(shaderSourceObject);
    }

    return {
      shader: shaderSourceObject,
      hasErrors: errorsMessage !== null,
      errorMessage: errorsMessage
    } as GLHCompileShaderResult;
  }

  /**
   * Links a program from two compiled shaders. Returns null, after logging, when either shader is missing (compileShader
   * returns null for one that did not compile): attaching null used to throw. A program that did not link is still
   * returned, after logging, as before.
   */
  static createProgram (graphicContext: WebGLRenderingContext, vertexShader: WebGLShader, fragmentShader: WebGLShader): WebGLProgram {
    const _GL = graphicContext;

    if (!vertexShader || !fragmentShader) {
      OFConsole.error(OFGLHelper, OFTranslations.Framework.GLHelper.createProgram,
        !vertexShader ? 'no vertex shader' : 'no fragment shader');
      return null;
    }

    const shaderProgram: WebGLProgram = _GL.createProgram();

    _GL.attachShader(shaderProgram, vertexShader);
    _GL.attachShader(shaderProgram, fragmentShader);
    _GL.linkProgram(shaderProgram);

    // If creating the shader program failed, alert
    if (!_GL.getProgramParameter(shaderProgram, _GL.LINK_STATUS)) {
      OFConsole.error(OFGLHelper, OFTranslations.Framework.GLHelper.createProgram,
        _GL.getProgramInfoLog(shaderProgram));
    }

    return shaderProgram;
  }

  static createProgramWithResults (graphicContext: WebGLRenderingContext, vertexShader: WebGLShader,
    fragmentShader: WebGLShader): GLHLinkShaderProgramResult {

    const _GL = graphicContext;
    const shaderProgram: WebGLProgram = _GL.createProgram();
    let errorsMessage: string = null;

    _GL.attachShader(shaderProgram, vertexShader);
    _GL.attachShader(shaderProgram, fragmentShader);
    _GL.linkProgram(shaderProgram);

    // If creating the shader program failed, alert
    if (!_GL.getProgramParameter(shaderProgram, _GL.LINK_STATUS)) {
      errorsMessage = _GL.getProgramInfoLog(shaderProgram);
    }

    return {
      shaderProgram: shaderProgram,
      hasErrors: errorsMessage !== null,
      errorMessage: errorsMessage
    } as GLHLinkShaderProgramResult;
  }

  /**
   * Compiles both shaders and links them into a program, and logs nothing: a failure comes back in the result. Both
   * shaders are compiled even when the first fails, so an editor can show both logs. The shader objects are deleted
   * once the program is linked (the program keeps what it needs), and on any failure everything this created is
   * deleted, so a failed build leaves nothing behind.
   */
  static buildProgram (graphicContext: WebGLRenderingContext, vertexSource: string,
    fragmentSource: string): GLHBuildProgramResult {

    const _GL = graphicContext;
    const vertex = OFGLHelper.compileStage(_GL, vertexSource, _GL.VERTEX_SHADER);
    const fragment = OFGLHelper.compileStage(_GL, fragmentSource, _GL.FRAGMENT_SHADER);

    if (vertex.errorMessage !== null || fragment.errorMessage !== null) {
      OFGLHelper.deleteShaders(_GL, vertex.shader, fragment.shader);

      return {
        shaderProgram: null,
        hasErrors: true,
        errorMessage: [vertex.errorMessage, fragment.errorMessage].filter((log) => log !== null).join('\n'),
        failedStage: vertex.errorMessage !== null ? 'vertex' : 'fragment'
      };
    }

    const shaderProgram = _GL.createProgram();

    if (!shaderProgram) {
      OFGLHelper.deleteShaders(_GL, vertex.shader, fragment.shader);
      return { shaderProgram: null, hasErrors: true, errorMessage: 'createProgram returned no program', failedStage: 'link' };
    }

    _GL.attachShader(shaderProgram, vertex.shader);
    _GL.attachShader(shaderProgram, fragment.shader);
    _GL.linkProgram(shaderProgram);

    const isLinked = !!_GL.getProgramParameter(shaderProgram, _GL.LINK_STATUS);
    const linkLog = isLinked ? null : (_GL.getProgramInfoLog(shaderProgram) || 'the program did not link');

    // Flagged for deletion: freed with the program (or now, if it did not link and is deleted below).
    OFGLHelper.deleteShaders(_GL, vertex.shader, fragment.shader);

    if (!isLinked) {
      _GL.deleteProgram(shaderProgram);
      return { shaderProgram: null, hasErrors: true, errorMessage: linkLog, failedStage: 'link' };
    }

    return { shaderProgram, hasErrors: false, errorMessage: null, failedStage: null };
  }

  /** One shader for buildProgram(): the object (null if none could be created) and its log, null when it compiled. */
  private static compileStage (_GL: WebGLRenderingContext, source: string,
    shaderType: number): { shader: WebGLShader | null; errorMessage: string | null } {

    const shader = _GL.createShader(shaderType);
    const stageName = shaderType === _GL.VERTEX_SHADER ? 'vertex' : 'fragment';

    if (!shader) {
      return { shader: null, errorMessage: `createShader returned no ${stageName} shader` };
    }

    _GL.shaderSource(shader, source);
    _GL.compileShader(shader);

    if (!_GL.getShaderParameter(shader, _GL.COMPILE_STATUS)) {
      return { shader, errorMessage: _GL.getShaderInfoLog(shader) || `the ${stageName} shader did not compile` };
    }

    return { shader, errorMessage: null };
  }

  private static deleteShaders (_GL: WebGLRenderingContext, ...shaders: WebGLShader[]): void {
    for (const shader of shaders) {
      if (shader) { _GL.deleteShader(shader); }
    }
  }
}
