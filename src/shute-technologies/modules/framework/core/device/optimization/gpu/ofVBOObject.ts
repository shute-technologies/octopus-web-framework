import { OFVBOPooler } from "./ofVBOPooler";
import { OFEnumVBOObjectType } from "./ofEnumVBOObjectType";
import { IOFRenderArgs } from "../../../../interfaces/iofRenderArgs";

export class OFVBOObject {

  static readonly defaultNodeLifeTime = 4500.0 / 1000.0;

  private _objectId: number;
  private _isAvailable: boolean;
  private _lifeTime: number;
  private _GL: WebGLRenderingContext;

  vbo: WebGLBuffer;
  bufferType: OFEnumVBOObjectType;
  isWaitingForDelete: boolean;
  
  get id (): number { return this._objectId; }     
  get isAvailable (): boolean { return this._isAvailable; } 

  constructor(private readonly _vboPooler: OFVBOPooler) {
    this._lifeTime = OFVBOObject.defaultNodeLifeTime;
    this.bufferType = OFEnumVBOObjectType.Unsigned;
    this._GL = _vboPooler.graphicDeviceOptManager.graphicDevice.graphicContext;
  }

  initialize(id: number): void {
    this._objectId = id;
    this._isAvailable = true;
    this.vbo = this._GL.createBuffer();
  }

  activate (bufferType: OFEnumVBOObjectType): void {
    if (this.bufferType === OFEnumVBOObjectType.Unsigned || !this.bufferType) {
      this.bufferType = bufferType;
    }
    
    this._isAvailable = false;
    this.renewLifeTime();
  }

  deactivate (): void {
    this._isAvailable = true;
    this.renewLifeTime();
  }

  /**
   * Restarts the idle countdown and clears `isWaitingForDelete`. A buffer that aged out and was handed out again
   * before the pool's next sweep used to be deleted while its new owner drew with it: "attempt to use a deleted
   * object", and that owner's batches (a particle system, a light map) drawn from whatever buffer was bound instead.
   * The audio pool had the same fault (OFAudioNodeObject.renewLifeTime()).
   */
  renewLifeTime (): void {
    this._lifeTime = OFVBOObject.defaultNodeLifeTime;
    this.isWaitingForDelete = false;
  }

  update (args: IOFRenderArgs): void {
    if (this._isAvailable) {
      this._lifeTime -= args.dt;
        
      if (this._lifeTime <= 0) {
        this.isWaitingForDelete = true;
      }
    }
  }

  destroy (): void {
    // Through the device, so a buffer it recorded as bound is not taken for bound after it is gone.
    this._vboPooler.graphicDeviceOptManager.graphicDevice.deleteBuffer(this.vbo);
  }
}
