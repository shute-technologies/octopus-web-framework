import { OFFramework } from "./ofFramework";
import { OFConsole } from "./helpers/ofConsole";
import { OFTranslations } from "./settings/ofTranslations";
import { OFSettings } from "./settings/ofSettings";

export class OFFrameworkFactory {

  private static _uniqueIdentifier = 0;
  private static _currentFramework = 0;
  private static _popedFramework = -1;
  private static _frameworks: OFFramework[] = [];

  static get currentFramewok(): OFFramework { return OFFrameworkFactory._frameworks[OFFrameworkFactory._currentFramework]; }

  static create(params: {} = null, customSettings: OFSettings = null): OFFramework {
    const instance = OFFramework.create(OFFrameworkFactory._uniqueIdentifier++, params, customSettings);
    this._frameworks.push(instance);

    // set this new one, the current framework
    OFFrameworkFactory._currentFramework = instance.frameworkIdentifier;

    return instance;
  }

  static popFramework(framework: OFFramework): void {
    if (OFFrameworkFactory._popedFramework == -1) {
      OFFrameworkFactory._popedFramework = OFFrameworkFactory._currentFramework;
      OFFrameworkFactory._currentFramework = framework.frameworkIdentifier;
    }
  }

  /**
   * Makes current again the framework popFramework() replaced. Does nothing when nothing is popped. The test was
   * inverted: after a pop this did nothing, and with nothing popped it made the current framework -1 (none).
   */
  static pushFramework() {
    if (OFFrameworkFactory._popedFramework !== -1) {
      OFFrameworkFactory._currentFramework = OFFrameworkFactory._popedFramework;
      OFFrameworkFactory._popedFramework = -1;
    }
  }

  static setCurrentFramework(identifier: number): void {
    // _uniqueIdentifier is the identifier the next create() gives: no framework has it yet.
    if (identifier >= OFFrameworkFactory._uniqueIdentifier || identifier < 0) {
      OFConsole.warn(OFFrameworkFactory, OFTranslations.Framework.FrameworkFactory.outOfBounds, identifier.toString());
    } else {
      OFFrameworkFactory._currentFramework = identifier;
    }
  }

  static getById(id: number): OFFramework {
    return OFFrameworkFactory._frameworks.find(x => x.frameworkIdentifier === id);
  }
}
