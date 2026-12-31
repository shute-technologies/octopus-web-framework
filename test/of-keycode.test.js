// QA-69 (octopus 2.2.0): OFEnumKeyCode held 34, 61 and 92 for the quote, = and \ keys, where browsers send 222, 187 (Firefox 61) and
// 220 as KeyboardEvent.keyCode; the bitmap font loader read its " and \ characters from those values, so it now names the characters.
const test = require('node:test');
const assert = require('node:assert/strict');
const { OFEnumKeyCode, OFBitmapFontLoader } = require('../lib/index.js');

test('QA-69: the quote, = and \\ keys hold the keyCode browsers send', () => {
  assert.equal(OFEnumKeyCode.QuotationMark, 222);
  assert.equal(OFEnumKeyCode.EqualsSign, 187);
  assert.equal(OFEnumKeyCode.Backslash, 220);
});

test('QA-69: no key shares its value with Page Down (34) any more, and the keys that were right are unchanged', () => {
  assert.equal(Object.values(OFEnumKeyCode).includes(34), false);
  assert.deepEqual([OFEnumKeyCode.A, OFEnumKeyCode.Space, OFEnumKeyCode.Enter, OFEnumKeyCode.Left, OFEnumKeyCode.Num_0, OFEnumKeyCode.F1],
    [65, 32, 13, 37, 96, 112]);
});

test('QA-69: the bitmap font loader\'s quote and backslash are the characters themselves', () => {
  assert.equal(OFBitmapFontLoader.QUOTATION_MARK, '"');
  assert.equal(OFBitmapFontLoader.BACKSLASH, '\\');
  assert.ok(OFBitmapFontLoader.ASCIIFilter.includes('"') && OFBitmapFontLoader.ASCIIFilter.includes('\\'));
});
