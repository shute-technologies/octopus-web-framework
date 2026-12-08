// The new device API (octopus 1.8, Doc/63 RD-36 to RD-39), its own entry point (RD-41): import it as
//   import { OFDevice } from 'shute-technologies.octopus-web-framework/lib/octopus2';
// The package entry does not re-export it, so a host that uses only the old API bundles none of it (the CJS lib cannot be
// tree-shaken). The old API imports nothing from here.
export * from './src/shute-technologies/modules/octopus2/ofDeviceTypes';
export * from './src/shute-technologies/modules/octopus2/ofDeviceResources';
export * from './src/shute-technologies/modules/octopus2/ofPipeline';
export * from './src/shute-technologies/modules/octopus2/ofProgram';
export * from './src/shute-technologies/modules/octopus2/ofStateCacheV2';
export * from './src/shute-technologies/modules/octopus2/ofVertexLayout';
export * from './src/shute-technologies/modules/octopus2/ofQuadBatch';
export * from './src/shute-technologies/modules/octopus2/ofDevice';
