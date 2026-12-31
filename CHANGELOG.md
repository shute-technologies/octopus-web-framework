# Changelog

## 2.2.0

- `OFEnumKeyCode` now holds the key codes browsers send (`KeyboardEvent.keyCode`) for three keys: `QuotationMark` is 222 (was 34, the code of Page Down, so Page Down matched it and the quote key never did), `EqualsSign` is 187 (was 61, which only Firefox sends; a host that reads Firefox's codes maps 61 to 187) and `Backslash` is 220 (was 92). A game that tested one of these now reacts to that key (Web Engine 2D QA-69). The values change, so this is a minor version.
- `OFBitmapFontLoader.QUOTATION_MARK` and `BACKSLASH` are the characters `"` and `\` themselves, no longer read from the key codes, so bitmap fonts parse as before.

## 2.1.1

- `OFVector2.left()` returned (1, 0) and `OFVector2.right()` (0, 1); they now return (-1, 0) and (1, 0) (Web Engine 2D QA-11b).
- `OFColor.fromObject` read each channel with `parseInt`, so a 0..1 channel such as 0.1 became 0; it now keeps the channels as numbers (QA-12).

## 2.1.0

- `OFDevice.flush()`: sends the context's queued commands on (`gl.flush()`) without waiting for them, and does nothing while
  the context is lost. A host that stops drawing for a while (Web Engine 2D's editor during a Play in its frame) calls it so the
  textures it deleted are freed, where a one-pixel `readPixels` would also wait for every upload still queued.

## 2.0.1

Fixes to a restored WebGL context (found by Web Engine 2D's context-loss acceptance test, Doc/63 RD-35):

- The colour-buffer extensions (`EXT_color_buffer_half_float`, else `EXT_color_buffer_float`) are enabled again when the
  context is restored, before the `restored` listeners run. A restored context has none enabled, so every half-float
  render target made after the restore was incomplete while `caps.halfFloatTargets` still said it would work.
- The shared quad index buffer made while the context was lost is made again after the restore.
- `counters.programs` drops the lost context's programs at the restore, and disposing one of them later no longer counts
  down again (the count was roughly doubled after each restore).

## 2.0.0

A major release: the device API that 1.8 added beside the old one (`OFDevice`, then under `lib/octopus2`) is now the
package's GPU layer, exported from the package root, and the old API is removed (Web Engine 2D's Doc/63 RD-40, RD-41).

### Removed, and what replaces it

| Removed | Instead |
| --- | --- |
| `OFFramework`, `OFFrameworkFactory`, `OFSettings`, the static current framework, `OFRenderLoop`, `OFDeltaTimeCorrector` | The host owns the page, the canvas and the frame: `OFDevice.create(canvas, options)`, its own `requestAnimationFrame` loop, and `device.endFrame()` after its draw. There is no 15-frame `dt` smoothing |
| `OFSceneManager`, `OFBaseScene` | The host's own scenes |
| The jQuery input of the framework | The host's own input (octopus no longer needs jQuery anywhere) |
| `OFGraphicDevice`, `OFGraphicDeviceManager`, `OFCanvasContextManager`, `OFDeviceCapabilities` | `OFDevice`: `caps`, `counters`, `pipeline()`, `beginTarget()` / `endTarget()`, `setViewport()`, `clear()`, `draw()`, `readPixels()`, `onFrameEnd()`, `on('lost' \| 'restored')` |
| `OFContentManager`, `OFImageContent`, `OFSoundContent`, `OFMaterialContent` | `device.createTexture(image \| canvas \| raw, params)` with explicit filter, wrap, mipmaps, `premultiply` and `flipY` (both false by default), and `texture.upload()` to upload again; sounds are the host's |
| `OFShaderAbstract`, `OFBaseShader`, `OFShaderTexture`, `OFShaderPrimitive`, `OFShaderFactory`, `OFDefaultShaderSources`, `OFGLHelper` | `device.createProgram(vertex, fragment)`: an `OFProgram` with its inputs from WebGL's reflection, or an `OFProgramError` (stage, line, message); uniforms of every type by name in each draw |
| `OFShaderAnalizer`, `OFEnumShaderLiterals`, `OFIShaderCodeInfo`, the `: Camera` style annotations | The host's own source conventions. `OFEnumShaderDataTypes` stays, because saved projects hold its values |
| `OFSprite`, `OFPolygonBatcher`, `OFOptSpriteBatcher`, `OFSpriteBatcher`, `OFPrimitiveQuad`, `OFPrimitiveCircle`, `OFPrimitiveGrid`, `OFAnimation`, `OFEffect2D*`, `OFCollisionHelper`, the VBO pool | `OFQuadBatch` (quads in any float layout, the shared 16-bit quad index buffer, growing buffers) and `OFBuffer` with an `OFVertexLayout` |
| `OFRenderCamera`, `OFViewport` | The host's own matrices, sent as uniforms |
| `OFRenderTarget` (1.x), `OFRenderTargetPool`, `OFFullscreenPass` | `device.createTarget(width, height, 'rgba8' \| 'half-float')`: the 1.8 `OFDeviceRenderTarget`, renamed `OFRenderTarget`, with `resize()` |
| `OFCBitmapTextfield2D` | The host lays out and draws text; `OFBitmapFontCharset` and `OFBitmapFontLoader` stay |
| `OFHTMLHelpers`, `OFInterval`, `IOFRenderArgs`, `IOFMoreRenderArgs`, `SVec2`-`SVec4`, `SMat2`-`SMat4` | The host's own |

### Changed

- `OFAudioDevice` takes no framework: `new OFAudioDevice(name?)`, then `initialize()`, and the host calls
  `update({ dt })` every frame (the framework's loop did). Its pooled-node fixes are kept.
- `OFDeviceRenderTarget` is `OFRenderTarget`.
- `lib/octopus2` is an alias of the package root.

### Added

- Texture parameters by axis and filter (`minFilter`, `magFilter`, `wrapS`, `wrapT`), `OFTexture.upload()` and
  `setParams()`, `OFBuffer.setData()`, `OFRenderTarget.resize()`.
- `OFDevice.clear(color, scissor?, colorMask?)`, which writes only the channels the colour mask allows (the last draw's, or the one given), `currentTarget`, `targetDepth`, `drawingBufferWidth` and `drawingBufferHeight`; a
  draw's texture may be `null`.
- `counters.textureBinds` and `counters.programs`.
- `OFDevice.checkProgram(vertex, fragment)`: every error a build would report, both stages' at once, keeping nothing.
- `OFDeviceOptions.desynchronized`; draw modes `'triangle-fan'` and `'line-loop'`.
- A uniform value with fewer components than its type is no longer sent (GL refuses it), nor recorded as sent.

### Kept

`OFColor`, `OFVector2`, `OFVector3`, `OFMath`, `OFHoming2`, `OFEnumBlendMode`, `OFEnumKeyCode`, `OFEnumTextAlign`,
`OFEnumShaderDataTypes`, `OFConsole`, the audio device and its node pool, and the bitmap-font data and loader.
