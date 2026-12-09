// Octopus 2 (Doc/63 "Octopus 2", D6): the device API is the package's GPU layer; the framework, its loop, the scene
// manager, the content manager, the first shader family and the old graphic device of 1.x are gone (CHANGELOG, 2.0.0).

// The device (RD-36 to RD-39, RD-44)
export * from './src/shute-technologies/modules/octopus2/ofDeviceTypes';
export * from './src/shute-technologies/modules/octopus2/ofDeviceResources';
export * from './src/shute-technologies/modules/octopus2/ofPipeline';
export * from './src/shute-technologies/modules/octopus2/ofProgram';
export * from './src/shute-technologies/modules/octopus2/ofStateCacheV2';
export * from './src/shute-technologies/modules/octopus2/ofVertexLayout';
export * from './src/shute-technologies/modules/octopus2/ofQuadBatch';
export * from './src/shute-technologies/modules/octopus2/ofDevice';

// Audio
export * from './src/shute-technologies/modules/framework/core/device/optimization/audio/ofAudioDeviceOptimizationManager';
export * from './src/shute-technologies/modules/framework/core/device/optimization/audio/ofAudioNodeObject';
export * from './src/shute-technologies/modules/framework/core/device/optimization/audio/ofAudioNodePooler';
export * from './src/shute-technologies/modules/framework/core/device/optimization/audio/ofEnumAudioNodeType';
export * from './src/shute-technologies/modules/framework/core/device/ofAudioDevice';

// Values, maths and enums
export type { OFDisposable } from './src/shute-technologies/modules/framework/common/ofDisposable';
export type { OFFrameArgs } from './src/shute-technologies/modules/framework/common/ofFrameArgs';
export * from './src/shute-technologies/modules/framework/core/render/graphics/ofColor';
export * from './src/shute-technologies/modules/framework/core/render/shader/ofEnumBlendMode';
export * from './src/shute-technologies/modules/cross-cutting/shader-analizer/ofEnumShaderDataTypes';
export * from './src/shute-technologies/modules/framework/enums/ofEnumKeyCode';
export * from './src/shute-technologies/modules/framework/enums/ofEnumTextAlign';
export * from './src/shute-technologies/modules/framework/helpers/ofConsole';
export * from './src/shute-technologies/modules/framework/math/interpolators/ofHoming2';
export * from './src/shute-technologies/modules/framework/math/ofMath';
export * from './src/shute-technologies/modules/framework/math/ofVector2';
export * from './src/shute-technologies/modules/framework/math/ofVector3';

// Bitmap fonts: the data and the parser (drawing them is the host's)
export * from './src/shute-technologies/modules/cross-cutting/font-loader/ofBitmapFontLoader';
export * from './src/shute-technologies/modules/cross-cutting/font-loader/data/ofBitmapFontCharset';
export * from './src/shute-technologies/modules/cross-cutting/font-loader/data/ofBitmapFontCharDescriptor';
export * from './src/shute-technologies/modules/cross-cutting/font-loader/data/ofBitmapFontKerning';
export * from './src/shute-technologies/modules/cross-cutting/font-loader/data/ofBitmapFontPage';
