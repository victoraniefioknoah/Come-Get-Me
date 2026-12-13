const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

class FakeImage {
  constructor() {
    this.attributes = new Map();
    this.classNames = new Set();
    this.classList = {
      add: (value) => this.classNames.add(value),
      remove: (value) => this.classNames.delete(value),
    };
  }

  set src(value) {
    this._src = value;
    if (this.onload) this.onload();
  }

  get src() {
    return this._src;
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }
}

test('preloads 40 unique couple photos and advances through each before repeating at 60 seconds', async () => {
  const currentPhoto = new FakeImage();
  currentPhoto.classNames.add('is-active');
  currentPhoto.isConnected = true;
  const images = [currentPhoto];
  const photoWash = {};
  const photoFrame = {
    isConnected: true,
    querySelector(selector) {
      return selector === '.hero-photo' ? currentPhoto : photoWash;
    },
    insertBefore(image) {
      assert.ok(image instanceof FakeImage);
    },
  };
  let interval;
  const context = {
    document: {
      querySelector: () => photoFrame,
      createElement: () => {
        const image = new FakeImage();
        images.push(image);
        return image;
      },
    },
    Image: class extends FakeImage {
      constructor() {
        super();
        images.push(this);
      }
    },
    Math,
    window: {
      setInterval(callback, delay) {
        interval = { callback, delay };
        return 1;
      },
      setTimeout(callback) {
        callback();
        return 1;
      },
      clearTimeout() {},
    },
  };
  const source = fs.readFileSync(path.join(__dirname, 'hero_slideshow.js'), 'utf8');
  vm.runInNewContext(source, context);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(interval.delay, 60_000);
  assert.equal(images.length, 42);
  const initialSource = currentPhoto.src;
  const displayedSources = [initialSource];
  for (let index = 0; index < 39; index += 1) {
    interval.callback();
    displayedSources.push(images.find((image) => image.classNames.has('is-active')).src);
  }
  assert.equal(new Set(displayedSources).size, 40);
  interval.callback();
  assert.equal(images.find((image) => image.classNames.has('is-active')).src, initialSource);
  assert.ok(displayedSources.every((sourceUrl) => sourceUrl.startsWith('https://images.unsplash.com/photo-')));
});
