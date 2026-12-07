import type { OFAttributeType, OFVertexLayout } from './ofDeviceTypes';

/** Bytes one component of an attribute type takes. */
export function attributeTypeBytes(type: OFAttributeType): number {
  switch (type) {
    case 'byte':
    case 'ubyte': return 1;
    case 'short':
    case 'ushort': return 2;
    default: return 4;
  }
}

/** The GL constant of an attribute type. */
export function attributeGLType(gl: WebGL2RenderingContext, type: OFAttributeType): number {
  switch (type) {
    case 'byte': return gl.BYTE;
    case 'ubyte': return gl.UNSIGNED_BYTE;
    case 'short': return gl.SHORT;
    case 'ushort': return gl.UNSIGNED_SHORT;
    default: return gl.FLOAT;
  }
}

const layoutIds = new WeakMap<object, number>();
const layoutOffsets = new WeakMap<object, number[]>();
let nextLayoutId = 1;

/** A number that names `layout` for as long as it lives: part of a vertex array's key. */
export function layoutId(layout: OFVertexLayout): number {
  let id = layoutIds.get(layout);

  if (id === undefined) { id = nextLayoutId++; layoutIds.set(layout, id); }

  return id;
}

/**
 * The byte offset of each attribute, in order, packed with no gaps (RD-39). Throws RangeError for a layout whose
 * attributes do not fit its stride. Computed once per layout object.
 */
export function offsetsOf(layout: OFVertexLayout): number[] {
  const known = layoutOffsets.get(layout);

  if (known) { return known; }

  const offsets: number[] = [];
  let at = 0;

  for (const attribute of layout.attributes) {
    offsets.push(at);
    at += attribute.size * attributeTypeBytes(attribute.type);
  }

  if (!(layout.stride >= at)) {
    throw new RangeError(`OFVertexLayout: the attributes take ${at} bytes and the stride is ${layout.stride}.`);
  }

  layoutOffsets.set(layout, offsets);

  return offsets;
}
