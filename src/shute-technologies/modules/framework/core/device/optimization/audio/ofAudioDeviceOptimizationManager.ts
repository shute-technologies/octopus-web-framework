import { OFAudioDevice } from "../../ofAudioDevice";
import { OFAudioNodePooler } from "./ofAudioNodePooler";
import type { OFFrameArgs } from "../../../../common/ofFrameArgs";

export class OFAudioDeviceOptimizationManager {

  private _audioNodePooler: OFAudioNodePooler;

  get audioNodePooler(): OFAudioNodePooler { return this._audioNodePooler; }

  constructor(readonly audioDevice: OFAudioDevice) {
    this._audioNodePooler = new OFAudioNodePooler(this);
    this._audioNodePooler.initialize();
  }

  update(args: OFFrameArgs): void {
    this._audioNodePooler.update(args);
  }
}