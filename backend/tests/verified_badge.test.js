const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { isIdentityAndPhotoVerified } = require('../utils/helpers');

test('isIdentityAndPhotoVerified requires both faceVerifiedAt and approved identity status', () => {
  assert.equal(isIdentityAndPhotoVerified(null), false);
  assert.equal(isIdentityAndPhotoVerified({}), false);
  assert.equal(isIdentityAndPhotoVerified({ faceVerifiedAt: new Date(), identityVerificationStatus: 'pending' }), false);
  assert.equal(isIdentityAndPhotoVerified({ faceVerifiedAt: new Date(), identityVerificationStatus: 'rejected' }), false);
  assert.equal(isIdentityAndPhotoVerified({ faceVerifiedAt: null, identityVerificationStatus: 'approved' }), false);
  assert.equal(isIdentityAndPhotoVerified({ faceVerifiedAt: new Date(), identityVerificationStatus: 'approved' }), true);
});

test('CGMVerifiedBadge renders blue checkmark badge and opens info panel on click', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const scriptSource = await readFile(path.join(projectRoot, 'frontend', 'assets', 'js', 'verified_badge.js'), 'utf8');

  function makeElement(tag) {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      children: [],
      attributes: {},
      listeners: {},
      textContent: '',
      id: '',
      open: false,
      isConnected: true,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) { this.children.push(...nodes); },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      showModal() { this.open = true; },
      close() { this.open = false; },
    };
    return el;
  }

  const body = makeElement('body');
  const windowObj = {
    document: {
      body,
      createElement: makeElement,
      createElementNS: (_ns, tag) => makeElement(tag),
    },
  };
  windowObj.window = windowObj;
  windowObj.document.defaultView = windowObj;

  vm.runInNewContext(scriptSource, { window: windowObj, document: windowObj.document });
  const heading = makeElement('h2');
  heading.textContent = 'Jennifer';

  assert.equal(windowObj.CGMVerifiedBadge.appendBadge(heading, false), null);
  assert.equal(heading.children.length, 0);

  const badge = windowObj.CGMVerifiedBadge.appendBadge(heading, true);
  assert.ok(badge);
  assert.equal(badge.className, 'cgm-verified-badge');
  assert.equal(badge.getAttribute('aria-label'), 'ID & Photo Verified');
  assert.equal(heading.children.length, 1);

  let stopped = false;
  let prevented = false;
  badge.listeners.click({
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(body.children.length, 1);
  const dialog = body.children[0];
  assert.equal(dialog.open, true);
  const dialogText = JSON.stringify(dialog);
  assert.match(dialogText, /ID & Photo Verified/);
  assert.match(dialogText, /Verified via live video selfie and ID match\./);
  assert.match(dialogText, /Important: Verification confirms identity, but does not guarantee someone's character or safety\./);
});

test('all member profile views include verified_badge.js and render the badge beside names', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const htmlFiles = ['app.html', 'discover.html', 'matches.html', 'messages.html'];
  for (const file of htmlFiles) {
    const html = await readFile(path.join(projectRoot, 'frontend', 'pages', file), 'utf8');
    assert.match(html, /\/assets\/js\/verified_badge\.js/);
  }

  const jsFiles = ['discover.js', 'explore.js', 'interest.js', 'matches.js', 'messages.js', 'feed.js', 'profile_overview.js'];
  for (const file of jsFiles) {
    const js = await readFile(path.join(projectRoot, 'frontend', 'assets', 'js', file), 'utf8');
    assert.match(js, /CGMVerifiedBadge\?\.appendBadge/);
  }
});
