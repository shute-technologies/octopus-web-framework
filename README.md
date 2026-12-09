![Publish to NPM](https://github.com/shute-technologies/octopus-web-framework/workflows/Publish%20to%20NPM/badge.svg) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) ![npm](https://img.shields.io/npm/v/shute-technologies.octopus-web-framework) ![GitHub last commit](https://img.shields.io/github/last-commit/shute-technologies/octopus-web-framework) ![npm](https://img.shields.io/npm/dt/shute-technologies.octopus-web-framework) ![npm bundle size](https://img.shields.io/bundlephobia/min/shute-technologies.octopus-web-framework)

Octopus is a thin, explicit WebGL2 layer for 2D games in TypeScript. Since 2.0 it is a **device**, not a framework: it
owns no page, no loop and no scenes. Your code owns the frame; octopus gives it buffers, textures, render targets,
programs, pipelines and quad batches, with a state cache that skips redundant GL calls. It also keeps colour and maths
types, an audio device with pooled Web Audio nodes, and the data and parser of bitmap fonts.

## A frame

```ts
import { OFDevice, OFEnumBlendMode, OFProgram, OFQuadBatch } from 'shute-technologies.octopus-web-framework';

const device = OFDevice.create(canvas, { antialias: true });            // WebGL2; the drawing buffer is not preserved
const program = device.createProgram(vertexSource, fragmentSource);      // GLSL ES 1.00 or 3.00
if (!(program instanceof OFProgram)) { throw new Error(`${program.stage}:${program.line} ${program.message}`); }

const texture = device.createTexture(image, { filter: 'linear', wrap: 'clamp' });   // straight alpha, not flipped
const batch = new OFQuadBatch(device, layout);                            // quads in any float layout, 16-bit indices
const pipeline = device.pipeline({ blend: OFEnumBlendMode.Alpha });

function frame() {
  device.beginTarget(null);                                               // the canvas
  device.clear([0, 0, 0, 1]);
  batch.begin();
  batch.pushQuads(vertices, quadCount);
  batch.draw({ program, pipeline, textures: { uTexture: texture }, uniforms: { uViewport: [800, 600] } });
  device.endTarget();
  device.endFrame();                                                      // onFrameEnd listeners run here
  requestAnimationFrame(frame);
}
```

Every draw names everything it needs (`device.draw({ program, pipeline, vertexBuffer, indexBuffer, layout, textures,
uniforms, count })`), so nothing is left bound from the last one. Uniforms of every type are sent from WebGL's own
reflection. `device.on('lost' | 'restored', listener)` reports a lost context; the host makes its resources again.
`device.counters` counts draws, binds, texture binds, state changes, target passes and live programs.

## The sample

`npm install`, then `npm start`, and open the page it serves: `entry.ts` draws a ring of moving quads from the sample
sprite sheet with the device and a quad batch. `npm test` builds the library and runs the tests under `test/`.

## Upgrading from 1.x

2.0 removes the framework and the old device layer. See [CHANGELOG.md](CHANGELOG.md) for what was removed and what
replaces each part.
