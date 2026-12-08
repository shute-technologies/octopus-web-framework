import { OFGraphicDevice } from '../../device/ofGraphicDevice';
import { OFFramework } from '../../../ofFramework';
import { OFBaseShader } from './ofBaseShader';
import { OFShaderTexture } from './ofShaderTexture';
import { OFShaderPrimitive } from './ofShaderPrimitive';
import { OFShaderAbstract } from './ofShaderAbstract';
import { OFTranslations } from '../../../settings/ofTranslations';
import { OFConsole } from '../../../helpers/ofConsole';
import { OFGLHelper, GLHBuildProgramResult } from '../../../helpers/ofGLHelper';
import { OFDefaultShaderSources, IOFDefaultShaderSource } from '../../../default-assets/ofDefaultShaderSources';
import { OFIShaderCodeInfo } from '../../../../cross-cutting/shader-analizer/data/ofIShaderCodeInfo';
import { OFShaderAnalizer } from '../../../../cross-cutting/shader-analizer/ofShaderAnalizer';
import { IDictionary } from 'shute-technologies.common-and-utils';

interface OFDictionary<T> { [Key: string]: T; }

export class OFShaderFactory {

  private readonly _framework: OFFramework;
  private readonly _shaderRepository: IDictionary<OFBaseShader>;

  get framework(): OFFramework { return this._framework; }

  constructor(readonly graphicDevice: OFGraphicDevice) {
    this._framework = graphicDevice.framework;
    this._shaderRepository = {};
  }

  retrieveShader<T extends OFBaseShader> (name: string): T {
    let shaderResult: OFBaseShader;

    // Search as UID
    if (this._shaderRepository.hasOwnProperty(name)) {
      shaderResult = this._shaderRepository[name];
    } else {
      // Search all Shaders by the Name
      for (const shaderName of Object.keys(this._shaderRepository)) {
        if (this._shaderRepository[shaderName].name === name) {
          shaderResult = this._shaderRepository[shaderName];
          break;
        }
      }
    }

    return shaderResult as T;
  }

  /**
   * The shader registered under `key` exactly, or null. Unlike retrieveShader(), a display name does not match: a shader
   * registered under its UID is not handed back for a name another one shares (octopus 1.8, Doc/53 P2.5).
   */
  getByKey<T extends OFBaseShader = OFBaseShader>(key: string): T | null {
    const repository = this._shaderRepository;

    return repository.hasOwnProperty(key) ? repository[key] as T : null;
  }

  loadDefault(): void {
    this.addShader('ShaderPrimitive', new OFShaderPrimitive(this, OFDefaultShaderSources.SourcesShaderPrimitive));
    this.addShader('ShaderTexture', new OFShaderTexture(this, OFDefaultShaderSources.SourcesShaderTexture));
  }

  loadAndAddShaderWithCodeInfo (shaderName: string, shaderObject: IOFDefaultShaderSource,
    shaderCodeInfo: OFIShaderCodeInfo = null, uid: string): OFShaderAbstract {

    if (!shaderCodeInfo) {
      shaderCodeInfo = OFShaderAnalizer.analize(shaderObject.vertex);
      shaderCodeInfo = OFShaderAnalizer.analize(shaderObject.fragment, shaderCodeInfo);
    }

    this._shaderRepository[uid] = new OFShaderAbstract(this, shaderObject, shaderCodeInfo);
    this._shaderRepository[uid].name = shaderName;

    OFConsole.log(this, OFTranslations.Framework.ShaderFactory.loadAndAddShaderWithCodeInfo,
      this._framework.frameworkIdentifier.toString(), shaderName);

    return this._shaderRepository[uid] as OFShaderAbstract;
  }

  addShader (shaderName: string, shader: OFBaseShader): void {
    this._shaderRepository[shaderName] = shader;
    this._shaderRepository[shaderName].name = shaderName;

    OFConsole.log(this, OFTranslations.Framework.ShaderFactory.addShader,
      this._framework.frameworkIdentifier.toString(), shaderName);
  }

  /** The linked program for `sourceTarget`, or null (the error is logged) when it does not compile or link. */
  instanceShader (sourceTarget: IOFDefaultShaderSource): WebGLProgram {
    return this.buildProgram(sourceTarget).shaderProgram;
  }

  /**
   * Compiles and links `sourceTarget` (sanitized first) through OFGLHelper.buildProgram(): the result carries the
   * program, or the step that failed and its log. A failure is also logged, as instanceShader() always did. Nothing
   * is left allocated by a failed build, and the shader objects of a good one are already deleted.
   */
  buildProgram (sourceTarget: IOFDefaultShaderSource): GLHBuildProgramResult {
    const _GL = this.graphicDevice.graphicContext;
    const result = OFGLHelper.buildProgram(_GL,
      OFShaderAnalizer.sanitize(sourceTarget.vertex), OFShaderAnalizer.sanitize(sourceTarget.fragment));

    if (result.hasErrors) {
      OFConsole.error(OFGLHelper, result.failedStage === 'link'
        ? OFTranslations.Framework.GLHelper.createProgram
        : OFTranslations.Framework.GLHelper.compileShader, result.errorMessage);
    }

    return result;
  }
}
