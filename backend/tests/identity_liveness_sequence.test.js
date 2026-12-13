const assert = require('node:assert/strict');
const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { evaluateMovementRecording } = require('../services/identity_analysis_service');

const poses = {
  straight: { noseX: 150, noseY: 125 },
  right: { noseX: 175, noseY: 125 },
  left: { noseX: 125, noseY: 125 },
  up: { noseX: 150, noseY: 110 },
  down: { noseX: 150, noseY: 140 },
};

function faceFor(step) {
  const { noseX, noseY } = poses[step];
  return {
    height: 100,
    landmarks: [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: noseX, y: noseY },
      { x: 125, y: 150 },
      { x: 175, y: 150 },
    ],
  };
}

function makeRecording(sequence) {
  return sequence.flatMap((step) => Array.from(
    { length: 3 },
    () => ({ faces: [faceFor(step)] }),
  ));
}

test('server accepts the centered right-left-up-down-center liveness sequence', () => {
  const result = evaluateMovementRecording(makeRecording([
    'straight',
    'right',
    'left',
    'up',
    'down',
    'straight',
  ]));

  assert.equal(result.sequence, 'passed');
  assert.deepEqual(result.checks.map((check) => check.step), [
    'straight',
    'right',
    'left',
    'up',
    'down',
    'straight',
  ]);
});

test('server rejects an out-of-order liveness sequence', () => {
  const result = evaluateMovementRecording(makeRecording([
    'straight',
    'left',
    'right',
    'up',
    'down',
    'straight',
  ]));

  assert.equal(result.sequence, 'failed');
});

test('browser, challenge endpoint, and server analysis use the same pose order', async () => {
  const frontendPath = path.join(__dirname, '..', '..', 'frontend', 'assets', 'js', 'identity_wizard.mjs');
  const controllerPath = path.join(__dirname, '..', 'controllers', 'verification_controller.js');
  const servicePath = path.join(__dirname, '..', 'services', 'identity_analysis_service.js');
  const [frontend, controller, service] = await Promise.all([
    readFile(frontendPath, 'utf8'),
    readFile(controllerPath, 'utf8'),
    readFile(servicePath, 'utf8'),
  ]);
  const readSteps = (source, name) => {
    const declaration = source.match(new RegExp(`const ${name} = (\\[[\\s\\S]*?\\]);`));
    assert.ok(declaration, `Expected ${name} to be declared.`);
    return JSON.parse(declaration[1].replace(/,\s*([}\]])/g, '$1').replace(/'/g, '"'));
  };
  const clientSteps = readSteps(frontend, 'FACE_CHALLENGES').map(([step]) => step);

  assert.deepEqual(clientSteps, readSteps(controller, 'LIVENESS_STEPS'));
  assert.deepEqual(clientSteps, readSteps(service, 'MOVEMENT_STEPS'));
});
