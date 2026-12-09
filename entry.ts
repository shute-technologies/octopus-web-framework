// The development page's sample (npm start): the smallest octopus 2 program. It makes a device on a canvas, a program,
// a texture from the sample sprite sheet and an OFQuadBatch, and draws a ring of moving quads every display refresh. The
// host owns the frame: it clears, draws, and ends the frame (onFrameEnd listeners run there). 1.x's space game sample
// used the framework, its scenes and OFSprite, which 2.0 removed.
import { OFColor } from './src/shute-technologies/modules/framework/core/render/graphics/ofColor';
import { OFEnumBlendMode } from './src/shute-technologies/modules/framework/core/render/shader/ofEnumBlendMode';
import { OFDevice } from './src/shute-technologies/modules/octopus2/ofDevice';
import { OFProgram } from './src/shute-technologies/modules/octopus2/ofProgram';
import { OFQuadBatch } from './src/shute-technologies/modules/octopus2/ofQuadBatch';
import type { OFVertexLayout } from './src/shute-technologies/modules/octopus2/ofDeviceTypes';

const vertexSource = `
attribute vec2 aPosition;
attribute vec2 aTextureCoord;
uniform vec2 uViewport;
varying vec2 vTextureCoord;
void main(void) {
  vTextureCoord = aTextureCoord;
  gl_Position = vec4(aPosition / uViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;

const fragmentSource = `
precision mediump float;
uniform sampler2D uTexture;
uniform vec4 uTint;
varying vec2 vTextureCoord;
void main(void) {
  gl_FragColor = texture2D(uTexture, vTextureCoord) * uTint;
}`;

const layout: OFVertexLayout = {
  attributes: [
    { name: 'aPosition', size: 2, type: 'float', normalized: false },
    { name: 'aTextureCoord', size: 2, type: 'float', normalized: false }
  ],
  stride: 16
};

function start(image: HTMLImageElement): void {
  const parent = document.getElementById('canvas-scene') || document.body;
  const canvas = document.createElement('canvas');

  canvas.width = 800;
  canvas.height = 600;
  parent.appendChild(canvas);

  const device = OFDevice.create(canvas, { antialias: true });
  const program = device.createProgram(vertexSource, fragmentSource);

  if (!(program instanceof OFProgram)) {
    throw new Error(`The sample's program did not build (${program.stage}, line ${program.line}): ${program.message}`);
  }

  const texture = device.createTexture(image, { filter: 'linear', wrap: 'clamp' });
  const batch = new OFQuadBatch(device, layout);
  const pipeline = device.pipeline({ blend: OFEnumBlendMode.Alpha });
  const tint = new OFColor(1, 1, 1, 1);
  const quad = new Float32Array(16);
  const size = 48;
  let seconds = 0;
  let last = performance.now();

  device.onFrameEnd(() => { /* a host reads pixels here, in the frame's task (RD-44) */ });

  const frame = (now: number) => {
    seconds += (now - last) / 1000;
    last = now;

    device.beginTarget(null);
    device.clear([0.1, 0.11, 0.13, 1]);
    batch.begin();

    for (let i = 0; i < 24; i++) {
      const angle = seconds + i * Math.PI / 12;
      const x = 400 + Math.cos(angle) * 220 - size / 2;
      const y = 300 + Math.sin(angle) * 220 - size / 2;

      // Triangle-strip corner order: top-left, top-right, bottom-left, bottom-right.
      quad.set([x, y, 0, 0, x + size, y, 1, 0, x, y + size, 0, 1, x + size, y + size, 1, 1]);
      batch.pushQuads(quad, 1);
    }

    batch.draw({ program, pipeline, textures: { uTexture: texture }, uniforms: { uViewport: [800, 600], uTint: [tint.r, tint.g, tint.b, tint.a] } });
    device.endTarget();
    device.endFrame();
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

(function main() {
  const image = new Image();

  image.onload = () => start(image);
  image.src = 'resources/spSpriteSheetGameElements.png';
})();
