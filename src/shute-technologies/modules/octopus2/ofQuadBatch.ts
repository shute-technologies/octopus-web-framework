import type { OFDevice } from './ofDevice';
import type { OFBuffer } from './ofDeviceResources';
import type { OFDrawCall, OFVertexLayout } from './ofDeviceTypes';

/**
 * Quads written in any vertex layout, drawn with the device's shared quad index buffer (RD-39, Doc/53 F7). Each quad is
 * 4 vertices in the corner order of a triangle strip, drawn as the triangles 0, 1, 2 and 2, 1, 3. The CPU array and the
 * GPU buffer grow as quads are added. The index buffer is 16-bit, so a batch holds at most `OFQuadBatch.maxQuads`:
 * `pushQuads` takes what fits and says how many that was, and the caller draws the batch and starts another with the rest.
 *
 * The layout is all `float` attributes, its stride a whole number of floats.
 */
export class OFQuadBatch {
  /** The most quads one batch holds: 16384 x 4 vertices is the most 16-bit indices reach. */
  static readonly maxQuads = 16384;

  private _vertices: Float32Array;
  private _quadCount = 0;
  private _buffer: OFBuffer | null;
  private _uploadedQuads = -1;

  readonly floatsPerVertex: number;

  get quadCount(): number { return this._quadCount; }
  get isFull(): boolean { return this._quadCount >= OFQuadBatch.maxQuads; }
  /** The indices a draw of the batch reads. */
  get indexCount(): number { return this._quadCount * 6; }

  constructor(private readonly _device: OFDevice, readonly layout: OFVertexLayout, initialQuads = 64) {
    if (layout.stride % 4 !== 0 || layout.attributes.some((attribute) => attribute.type !== 'float')) {
      throw new RangeError('OFQuadBatch: the layout must be float attributes with a stride of whole floats.');
    }

    this.floatsPerVertex = layout.stride / 4;
    this._vertices = new Float32Array(Math.max(1, Math.min(initialQuads, OFQuadBatch.maxQuads)) * 4 * this.floatsPerVertex);
    this._buffer = _device.createBuffer('vertex', 'dynamic', this._vertices.byteLength);
  }

  /** Empties the batch for the next frame; the arrays keep their size. */
  begin(): void {
    this._quadCount = 0;
    this._uploadedQuads = -1;
  }

  /**
   * Adds quads from `vertices`, `quadCount` of them (or as many as it holds), 4 vertices of `floatsPerVertex` floats
   * each. Returns how many were added: fewer than asked when the batch fills up (the 16-bit guard).
   */
  pushQuads(vertices: ArrayLike<number>, quadCount: number): number {
    const floatsPerQuad = this.floatsPerVertex * 4;
    const fitting = Math.min(Math.floor(quadCount), Math.floor(vertices.length / floatsPerQuad), OFQuadBatch.maxQuads - this._quadCount);

    if (!(fitting > 0)) { return 0; }

    const needed = (this._quadCount + fitting) * floatsPerQuad;

    if (needed > this._vertices.length) {
      const grown = new Float32Array(Math.min(Math.max(needed, this._vertices.length * 2), OFQuadBatch.maxQuads * floatsPerQuad));

      grown.set(this._vertices.subarray(0, this._quadCount * floatsPerQuad));
      this._vertices = grown;
    }

    const target = this._vertices;
    const length = fitting * floatsPerQuad;
    const offset = this._quadCount * floatsPerQuad;

    if (ArrayBuffer.isView(vertices)) {
      target.set((vertices as unknown as Float32Array).subarray(0, length), offset);
    } else {
      for (let i = 0; i < length; i++) { target[offset + i] = vertices[i]; }
    }

    this._quadCount += fitting;

    return fitting;
  }

  /** Copies the quads to the GPU buffer, growing it first when they do not fit. */
  upload(): void {
    const buffer = this._buffer;

    if (!buffer || this._quadCount === 0 || this._uploadedQuads === this._quadCount) { return; }

    const bytes = this._quadCount * 4 * this.floatsPerVertex * 4;

    buffer.grow(bytes);
    buffer.write(this._vertices.subarray(0, bytes / 4));
    this._uploadedQuads = this._quadCount;
  }

  /** Uploads and draws the batch with `call`'s program, pipeline, textures and uniforms. Draws nothing when it is empty. */
  draw(call: Pick<OFDrawCall, 'program' | 'pipeline' | 'textures' | 'uniforms'>): void {
    if (!this._buffer || this._quadCount === 0) { return; }

    this.upload();
    this._device.draw({
      program: call.program,
      pipeline: call.pipeline,
      textures: call.textures,
      uniforms: call.uniforms,
      vertexBuffer: this._buffer,
      indexBuffer: this._device.quadIndexBuffer(),
      indexType: 'uint16',
      layout: this.layout,
      count: this.indexCount
    });
  }

  /** Deletes the GPU buffer. */
  dispose(): void {
    if (this._buffer) { this._buffer.dispose(); }

    this._buffer = null;
    this._quadCount = 0;
  }
}
