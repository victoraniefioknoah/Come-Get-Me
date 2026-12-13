const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

class ViewerElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.clientWidth = 100;
    this.scrollLeft = 0;
    this.open = false;
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
  }

  append(...children) {
    children.forEach((child) => {
      child.offsetLeft = this.children.length * this.clientWidth;
      this.children.push(child);
    });
  }

  replaceChildren(...children) {
    this.children = [];
    this.scrollLeft = 0;
    this.append(...children);
  }

  addEventListener(type, listener) {
    this.listeners[type] = [...(this.listeners[type] || []), listener];
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  focus() {}

  showModal() {
    this.open = true;
  }

  close() {
    this.open = false;
  }

  scrollTo({ left }) {
    this.scrollLeft = left;
    (this.listeners.scroll || []).forEach((listener) => listener());
  }

  click() {
    (this.listeners.click || []).forEach((listener) => listener({ target: this }));
  }
}

test('full-size photo viewer opens at the selected image and supports previous/next controls', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const script = await readFile(
    path.join(projectRoot, 'frontend', 'assets', 'js', 'profile_photo_viewer.js'),
    'utf8',
  );
  const body = new ViewerElement('body');
  const window = { location: { origin: 'https://comegetme.example' } };
  const document = {
    body,
    createElement: (tagName) => new ViewerElement(tagName),
  };
  vm.runInNewContext(script, { document, URL, window });

  window.CGMProfilePhotoViewer.open([
    '/api/profiles/member/photos/0',
    '/api/profiles/member/photos/1',
  ], 1);

  const dialog = body.children[0];
  const previous = dialog.children[1];
  const track = dialog.children[2];
  const next = dialog.children[3];
  const count = dialog.children[4];
  assert.equal(dialog.open, true);
  assert.equal(track.children.length, 2);
  assert.equal(track.scrollLeft, 100);
  assert.equal(track.children[1].children[0].alt, 'Profile photo 2 of 2');
  assert.equal(count.textContent, '2 / 2');
  assert.equal(next.disabled, true);

  previous.click();

  assert.equal(track.scrollLeft, 0);
  assert.equal(count.textContent, '1 / 2');
  assert.equal(previous.disabled, true);
  assert.equal(next.disabled, false);

  dialog.children[0].click();
  assert.equal(dialog.open, false);
});
