// F8 (Doc/53): popFramework(f) makes `f` current for a while, and pushFramework() gives back the framework it replaced.
// pushFramework's test was inverted: after a pop it did nothing, and with nothing popped it made the current framework -1.
const test = require('node:test');
const assert = require('node:assert/strict');
const { OFFrameworkFactory } = require('../lib/index.js');

// The factory is static. Two stand-in frameworks, with the state restored after each test.
function withFrameworks(fn) {
  const saved = {
    frameworks: OFFrameworkFactory._frameworks,
    current: OFFrameworkFactory._currentFramework,
    popped: OFFrameworkFactory._popedFramework,
    unique: OFFrameworkFactory._uniqueIdentifier
  };
  const first = { frameworkIdentifier: 0 };
  const second = { frameworkIdentifier: 1 };

  OFFrameworkFactory._frameworks = [first, second];
  OFFrameworkFactory._currentFramework = 0;
  OFFrameworkFactory._popedFramework = -1;
  OFFrameworkFactory._uniqueIdentifier = 2;

  try {
    fn(first, second);
  } finally {
    OFFrameworkFactory._frameworks = saved.frameworks;
    OFFrameworkFactory._currentFramework = saved.current;
    OFFrameworkFactory._popedFramework = saved.popped;
    OFFrameworkFactory._uniqueIdentifier = saved.unique;
  }
}

test('pushFramework gives back the framework popFramework replaced', () => {
  withFrameworks((first, second) => {
    OFFrameworkFactory.popFramework(second);
    assert.equal(OFFrameworkFactory.currentFramewok, second);

    OFFrameworkFactory.pushFramework();
    assert.equal(OFFrameworkFactory.currentFramewok, first);
  });
});

test('pushFramework with nothing popped leaves the current framework alone', () => {
  withFrameworks((first) => {
    OFFrameworkFactory.pushFramework();
    assert.equal(OFFrameworkFactory.currentFramewok, first);
  });
});

test('after a push, the next pop and push pair works again', () => {
  withFrameworks((first, second) => {
    OFFrameworkFactory.popFramework(second);
    OFFrameworkFactory.pushFramework();
    OFFrameworkFactory.popFramework(second);
    assert.equal(OFFrameworkFactory.currentFramewok, second);

    OFFrameworkFactory.pushFramework();
    assert.equal(OFFrameworkFactory.currentFramewok, first);
  });
});

test('setCurrentFramework refuses an identifier no framework has, with a warning', () => {
  const { captureConsole } = require('./helpers');

  withFrameworks((first) => {
    // Two frameworks: identifiers 0 and 1. 2 is the next one create() would give, not an existing one.
    const lines = captureConsole(() => OFFrameworkFactory.setCurrentFramework(2));

    assert.equal(OFFrameworkFactory.currentFramewok, first);
    assert.equal(lines.filter((l) => l.level === 'warn').length, 1);
  });
});
