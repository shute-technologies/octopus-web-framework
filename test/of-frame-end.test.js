// RD-44 (Doc/63): a hook called right after a frame's draw, in the same task, so a host can read pixels without
// preserveDrawingBuffer. octopus 1.8 keeps the preserved buffer; A3.2 drops it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib/index.js');
const { createFakeGL, makeGraphicDevice } = require('./fake-webgl');

const { OFFramework, OFGraphicDeviceManager, OFFrameworkFactory } = lib;

test('onFrameEnd listeners run in order on endFrame(), until disposed', () => {
  const device = makeGraphicDevice(lib, createFakeGL());
  const log = [];
  const first = device.onFrameEnd(() => log.push('first'));
  device.onFrameEnd(() => log.push('second'));

  device.endFrame();
  first.dispose();
  device.endFrame();

  assert.deepEqual(log, ['first', 'second', 'second']);
});

test('a listener that disposes itself, or another, while the frame ends does not skip the rest', () => {
  const device = makeGraphicDevice(lib, createFakeGL());
  const log = [];
  const self = device.onFrameEnd(() => { log.push('a'); self.dispose(); });
  device.onFrameEnd(() => log.push('b'));

  device.endFrame();
  device.endFrame();

  assert.deepEqual(log, ['a', 'b', 'b']);
});

test('a throwing listener does not stop the others; the first error is thrown after them', () => {
  const device = makeGraphicDevice(lib, createFakeGL());
  const log = [];
  device.onFrameEnd(() => { throw new Error('boom'); });
  device.onFrameEnd(() => log.push('still runs'));

  assert.throws(() => device.endFrame(), /boom/);
  assert.deepEqual(log, ['still runs']);
});

test('the device manager ends the frame of every device', () => {
  const manager = new OFGraphicDeviceManager({});
  const log = [];
  manager._graphicDevices.main = makeGraphicDevice(lib, createFakeGL());
  manager._graphicDevices.other = makeGraphicDevice(lib, createFakeGL());
  manager._graphicDevices.main.onFrameEnd(() => log.push('main'));
  manager._graphicDevices.other.onFrameEnd(() => log.push('other'));

  manager.endFrame();

  assert.deepEqual(log, ['main', 'other']);
});

test('OFFramework.update fires the frame end right after the devices and the scenes have drawn, in the same call', () => {
  const log = [];
  const saved = { frameworks: OFFrameworkFactory._frameworks, current: OFFrameworkFactory._currentFramework };
  const framework = Object.create(OFFramework.prototype);

  Object.assign(framework, {
    frameworkIdentifier: 0,
    _parentDivNode: {},
    _deltaTimeCorrector: { recomputeDeltaTime: (dt) => dt },
    _graphicDeviceManager: { update: () => log.push('devices'), endFrame: () => log.push('frame end') },
    _sceneManager: { update: () => log.push('scenes') },
    _audioDevice: { update: () => log.push('audio') }
  });
  OFFrameworkFactory._frameworks = [framework];
  OFFrameworkFactory._currentFramework = 0;

  try {
    framework.update({ dt: 0.016 });
  } finally {
    OFFrameworkFactory._frameworks = saved.frameworks;
    OFFrameworkFactory._currentFramework = saved.current;
  }

  assert.deepEqual(log, ['devices', 'scenes', 'frame end', 'audio']);
});

test('octopus 1.8 still creates its context with preserveDrawingBuffer: true', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src/shute-technologies/modules/framework/core/ofCanvasContextManager.ts'), 'utf8');

  assert.match(source, /preserveDrawingBuffer: true/);
});

test('OFFramework.endsFrame is true by default; set false, update() does not end the frame and the host does', () => {
  const log = [];
  const saved = { frameworks: OFFrameworkFactory._frameworks, current: OFFrameworkFactory._currentFramework };
  const framework = Object.create(OFFramework.prototype);

  Object.assign(framework, {
    frameworkIdentifier: 0,
    _parentDivNode: {},
    _deltaTimeCorrector: { recomputeDeltaTime: (dt) => dt },
    _graphicDeviceManager: { update: () => log.push('devices'), endFrame: () => log.push('frame end') },
    _sceneManager: { update: () => log.push('scenes') },
    _audioDevice: { update: () => log.push('audio') }
  });
  OFFrameworkFactory._frameworks = [framework];
  OFFrameworkFactory._currentFramework = 0;

  try {
    // A framework made with Object.create has run no field initialisers: undefined reads as the default, true.
    framework.update({ dt: 0.016 });
    assert.equal(log.includes('frame end'), true);

    log.length = 0;
    framework.endsFrame = false;
    framework.update({ dt: 0.016 });
    assert.deepEqual(log, ['devices', 'scenes', 'audio']);
  } finally {
    OFFrameworkFactory._frameworks = saved.frameworks;
    OFFrameworkFactory._currentFramework = saved.current;
  }
});
