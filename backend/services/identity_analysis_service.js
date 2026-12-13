// Runs local, advisory identity analysis without sending biometric or document data to a vendor.
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const { spawn } = require('node:child_process');
const sharp = require('sharp');
const ort = require('onnxruntime-node');
const ffmpegPath = require('ffmpeg-static');
const { createWorker } = require('tesseract.js');
const englishData = require('@tesseract.js-data/eng');

const MODEL_DIRECTORY = path.join(__dirname, '..', 'models', 'onnx');
const MODEL_VERSIONS = Object.freeze({
  faceDetection: 'YuNet-2023mar-opencv-zoo-48b10fa505ae',
  faceComparison: 'SFace-2021dec-opencv-zoo-48b10fa505ae',
  presentationAttack: 'MiniFASNetV2SE-facenox-2f8dd93dd0fd',
  ocr: 'Tesseract.js-7.0.0-eng-4.0.0',
});
const MOVEMENT_STEPS = ['straight', 'right', 'left', 'up', 'down', 'straight'];
const FACE_EVIDENCE_KEYS = ['selfie'];
const MAX_RECORDING_BYTES = 8 * 1024 * 1024;
const MAX_RECORDING_SECONDS = 60;
const YUNET_SIZE = 640;
const SFACE_COSINE_THRESHOLD = 0.363;
let modelSessionsPromise;
let ocrWorkerPromise;

function isIdentityAnalysisConfigured() {
  const modelFiles = ['yunet.onnx', 'sface.onnx', 'minifasnet.onnx'];
  return modelFiles.every((file) => fs.existsSync(path.join(MODEL_DIRECTORY, file)))
    && fs.existsSync(path.join(englishData.langPath, 'eng.traineddata.gz'));
}

function createBadImageError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

// Decodes bounded MP4/WebM recordings into server-generated frames for independent review.
async function decodeIdentityVideo(file) {
  const buffer = file && file.buffer;
  const signatureValid = Buffer.isBuffer(buffer)
    && ((file.mimetype === 'video/webm' && buffer.length >= 4
      && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
      || (file.mimetype === 'video/mp4' && buffer.length >= 12
        && buffer.toString('ascii', 4, 8) === 'ftyp'));
  if (!signatureValid || buffer.length > MAX_RECORDING_BYTES) {
    throw createBadImageError('The face recording is not a valid, supported MP4 or WebM file under 8 MB.');
  }
  if (!ffmpegPath) throw new Error('The server video decoder is not available on this platform.');

  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'cgm-identity-video-'));
  const extension = file.mimetype === 'video/webm' ? 'webm' : 'mp4';
  const inputPath = path.join(directory, `recording.${extension}`);
  const outputPattern = path.join(directory, 'frame-%03d.jpg');
  try {
    await fsp.writeFile(inputPath, buffer, { flag: 'wx', mode: 0o600 });
    const stderr = await new Promise((resolve, reject) => {
      const child = spawn(ffmpegPath, [
        '-nostdin', '-hide_banner', '-i', inputPath,
        '-map', '0:v:0', '-an', '-sn', '-dn',
        '-vf', 'fps=3,scale=640:640:force_original_aspect_ratio=decrease',
        '-frames:v', '180', '-q:v', '4', '-f', 'image2', outputPattern,
      ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let output = '';
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, 20000);
      child.stderr.on('data', (chunk) => {
        output = (output + chunk.toString()).slice(-16000);
      });
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(new Error(`The face recording decoder could not start: ${error.message}`));
      });
      child.once('close', (code) => {
        clearTimeout(timeout);
        if (timedOut) reject(new Error('The face recording took too long to decode.'));
        else if (code !== 0) reject(createBadImageError('The face recording could not be decoded.'));
        else resolve(output);
      });
    });
    const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
    if (!durationMatch) throw createBadImageError('The recording duration could not be verified.');
    const duration = Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60
      + Number(durationMatch[3]);
    if (duration < 8 || duration > MAX_RECORDING_SECONDS) {
      throw createBadImageError('The face recording must be between 8 and 60 seconds long.');
    }
    const frameNames = (await fsp.readdir(directory))
      .filter((name) => /^frame-\d{3}\.jpg$/.test(name))
      .sort();
    if (frameNames.length < 15 || frameNames.length > 180) {
      throw createBadImageError('The recording does not contain enough usable video frames.');
    }
    const frames = await Promise.all(frameNames.map(async (name) => {
      const frameBuffer = await fsp.readFile(path.join(directory, name));
      return { buffer: frameBuffer, mimetype: 'image/jpeg', size: frameBuffer.length };
    }));
    return { duration, frames };
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
}

async function loadModelSessions() {
  if (!modelSessionsPromise) {
    modelSessionsPromise = Promise.all([
      ort.InferenceSession.create(path.join(MODEL_DIRECTORY, 'yunet.onnx'), {
        executionProviders: ['cpu'],
        graphOptimizationLevel: 'all',
        executionMode: 'sequential',
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
      }),
      ort.InferenceSession.create(path.join(MODEL_DIRECTORY, 'sface.onnx'), {
        executionProviders: ['cpu'],
        graphOptimizationLevel: 'all',
        executionMode: 'sequential',
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
      }),
      ort.InferenceSession.create(path.join(MODEL_DIRECTORY, 'minifasnet.onnx'), {
        executionProviders: ['cpu'],
        graphOptimizationLevel: 'all',
        executionMode: 'sequential',
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
      }),
    ]).then(([detector, recognizer, presentationAttack]) => ({
      detector,
      recognizer,
      presentationAttack,
    })).catch((error) => {
      modelSessionsPromise = null;
      throw new Error(`Local identity analysis models could not be loaded: ${error.message}`);
    });
  }
  return modelSessionsPromise;
}

async function loadOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = createWorker('eng', 1, {
      langPath: englishData.langPath,
      gzip: englishData.gzip,
      cacheMethod: 'none',
    }).then(async (worker) => {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      return worker;
    }).catch((error) => {
      ocrWorkerPromise = null;
      throw new Error(`Local document text analysis could not be loaded: ${error.message}`);
    });
  }
  return ocrWorkerPromise;
}

async function decodeImage(file, minimumDocumentSize = false) {
  let decoded;
  try {
    decoded = await sharp(file.buffer, { limitInputPixels: 24000000 })
      .rotate()
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw createBadImageError('One of the uploaded images could not be decoded. Capture it again and retry.');
  }
  if (decoded.info.channels !== 3) {
    throw createBadImageError('Verification images must contain standard RGB pixels.');
  }
  if (minimumDocumentSize
    ? Math.max(decoded.info.width, decoded.info.height) < 500
      || Math.min(decoded.info.width, decoded.info.height) < 300
    : Math.min(decoded.info.width, decoded.info.height) < 200) {
    throw createBadImageError(minimumDocumentSize
      ? 'Each document image must be at least 500 by 300 pixels.'
      : 'Face evidence is too small to analyze. Capture it again at a larger size.');
  }
  const expectedFormats = {
    'image/jpeg': 'jpeg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const metadata = await sharp(file.buffer, { limitInputPixels: 24000000 }).metadata();
  if (expectedFormats[file.mimetype] !== metadata.format) {
    throw createBadImageError('The uploaded image format does not match its file type.');
  }
  return {
    data: decoded.data,
    width: decoded.info.width,
    height: decoded.info.height,
  };
}

async function makeDetectorTensor(image) {
  const resized = await sharp(image.data, {
    raw: { width: image.width, height: image.height, channels: 3 },
  }).resize(YUNET_SIZE, YUNET_SIZE, { fit: 'fill' }).raw().toBuffer();
  const data = new Float32Array(3 * YUNET_SIZE * YUNET_SIZE);
  const planeSize = YUNET_SIZE * YUNET_SIZE;
  for (let pixel = 0; pixel < planeSize; pixel += 1) {
    const offset = pixel * 3;
    data[pixel] = resized[offset + 2];
    data[planeSize + pixel] = resized[offset + 1];
    data[planeSize * 2 + pixel] = resized[offset];
  }
  return new ort.Tensor('float32', data, [1, 3, YUNET_SIZE, YUNET_SIZE]);
}

function overlapRatio(left, right) {
  const x1 = Math.max(left.x, right.x);
  const y1 = Math.max(left.y, right.y);
  const x2 = Math.min(left.x + left.width, right.x + right.width);
  const y2 = Math.min(left.y + left.height, right.y + right.height);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = left.width * left.height + right.width * right.height - intersection;
  return union > 0 ? intersection / union : 0;
}

function detectFacesFromOutputs(outputs, image) {
  const candidates = [];
  const strides = [8, 16, 32];
  const scaleX = image.width / YUNET_SIZE;
  const scaleY = image.height / YUNET_SIZE;
  strides.forEach((stride, headIndex) => {
    const cls = outputs[`cls_${stride}`].data;
    const objectness = outputs[`obj_${stride}`].data;
    const boxes = outputs[`bbox_${stride}`].data;
    const landmarks = outputs[`kps_${stride}`].data;
    const columns = YUNET_SIZE / stride;
    const rows = YUNET_SIZE / stride;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;
        const score = Math.sqrt(Math.min(1, Math.max(0, cls[index]))
          * Math.min(1, Math.max(0, objectness[index])));
        if (score < 0.6) continue;
        const xCenter = (column + boxes[index * 4]) * stride;
        const yCenter = (row + boxes[index * 4 + 1]) * stride;
        const width = Math.exp(boxes[index * 4 + 2]) * stride;
        const height = Math.exp(boxes[index * 4 + 3]) * stride;
        const x = (xCenter - width / 2) * scaleX;
        const y = (yCenter - height / 2) * scaleY;
        const face = {
          x,
          y,
          width: width * scaleX,
          height: height * scaleY,
          score,
          landmarks: [],
        };
        for (let point = 0; point < 5; point += 1) {
          face.landmarks.push({
            x: (landmarks[index * 10 + point * 2] + column) * stride * scaleX,
            y: (landmarks[index * 10 + point * 2 + 1] + row) * stride * scaleY,
          });
        }
        if (face.width >= 60 && face.height >= 60
          && face.x >= 0 && face.y >= 0
          && face.x + face.width <= image.width
          && face.y + face.height <= image.height) {
          candidates.push(face);
        }
      }
    }
  });
  candidates.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const candidate of candidates) {
    if (kept.every((face) => overlapRatio(face, candidate) <= 0.3)) kept.push(candidate);
    if (kept.length >= 10) break;
  }
  return kept;
}

async function detectFaces(image, detector) {
  const input = await makeDetectorTensor(image);
  const outputs = await detector.run({ input });
  return detectFacesFromOutputs(outputs, image);
}

function reflectedIndex(index, size) {
  if (size <= 1) return 0;
  let reflected = index;
  while (reflected < 0 || reflected >= size) {
    reflected = reflected < 0 ? -reflected : (2 * size) - reflected - 2;
  }
  return reflected;
}

async function cropForPresentationAttack(image, face) {
  const side = Math.max(face.width, face.height) * 1.5;
  if (!Number.isFinite(side) || side < 60 || side > 1600) return null;
  const cropSide = Math.round(side);
  const originX = Math.floor(face.x + face.width / 2 - cropSide / 2);
  const originY = Math.floor(face.y + face.height / 2 - cropSide / 2);
  const crop = Buffer.alloc(cropSide * cropSide * 3);
  for (let y = 0; y < cropSide; y += 1) {
    const sourceY = reflectedIndex(originY + y, image.height);
    for (let x = 0; x < cropSide; x += 1) {
      const sourceX = reflectedIndex(originX + x, image.width);
      const sourceOffset = (sourceY * image.width + sourceX) * 3;
      const targetOffset = (y * cropSide + x) * 3;
      image.data.copy(crop, targetOffset, sourceOffset, sourceOffset + 3);
    }
  }
  return sharp(crop, {
    raw: { width: cropSide, height: cropSide, channels: 3 },
  }).resize(128, 128, { fit: 'fill', kernel: sharp.kernel.lanczos3 }).raw().toBuffer();
}

async function getPresentationFinding(image, face, model) {
  const cropped = await cropForPresentationAttack(image, face);
  if (!cropped) return 'uncertain';
  const planeSize = 128 * 128;
  const data = new Float32Array(planeSize * 3);
  for (let pixel = 0; pixel < planeSize; pixel += 1) {
    const offset = pixel * 3;
    data[pixel] = cropped[offset + 2] / 255;
    data[planeSize + pixel] = cropped[offset + 1] / 255;
    data[planeSize * 2 + pixel] = cropped[offset] / 255;
  }
  const input = new ort.Tensor('float32', data, [1, 3, 128, 128]);
  const output = await model.run({ input });
  const logits = output.output.data;
  if (!Number.isFinite(logits[0]) || !Number.isFinite(logits[1])) return 'uncertain';
  if (logits[0] === logits[1]) return 'uncertain';
  return logits[0] > logits[1] ? 'real_like' : 'spoof_like';
}

function facePose(face) {
  if (!face || face.landmarks.length !== 5) return null;
  const [eyeOne, eyeTwo, nose, mouthOne, mouthTwo] = face.landmarks;
  const eyeCenter = { x: (eyeOne.x + eyeTwo.x) / 2, y: (eyeOne.y + eyeTwo.y) / 2 };
  const mouthCenter = { x: (mouthOne.x + mouthTwo.x) / 2, y: (mouthOne.y + mouthTwo.y) / 2 };
  const eyeDistance = Math.hypot(eyeTwo.x - eyeOne.x, eyeTwo.y - eyeOne.y);
  if (eyeDistance < 1 || face.height < 1 || mouthCenter.y <= eyeCenter.y) return null;
  return {
    yaw: (nose.x - eyeCenter.x) / eyeDistance,
    pitch: (nose.y - eyeCenter.y) / face.height,
    verticalRatio: (nose.y - eyeCenter.y) / (mouthCenter.y - eyeCenter.y),
  };
}

function expectedDirection(step, pose, straightPose) {
  if (!pose) return 'unclear';
  if (step === 'straight') {
    return Math.abs(pose.yaw) < 0.16 && pose.pitch > 0.12 && pose.pitch < 0.52
      ? 'straight'
      : 'unclear';
  }
  if (step === 'left' || step === 'right') {
    if (Math.abs(pose.yaw) < 0.13) return 'straight';
    const left = pose.yaw < 0 ? 'left' : 'right';
    return Math.abs(pose.yaw) >= 0.16 ? left : 'unclear';
  }
  if (!straightPose) return 'unclear';
  const change = pose.verticalRatio - straightPose.verticalRatio;
  if (Math.abs(change) < 0.08) return 'straight';
  if (Math.abs(change) < 0.12) return 'unclear';
  return change < 0 ? 'up' : 'down';
}

function evaluateMovementEvidence(faceDetections) {
  const straightPose = facePose(faceDetections.straight && faceDetections.straight[0]);
  const checks = MOVEMENT_STEPS.map((step) => {
    const faces = faceDetections[step] || [];
    const observedDirection = faces.length === 1
      ? expectedDirection(step, facePose(faces[0]), straightPose)
      : 'unclear';
    const result = observedDirection === step
      ? 'pass'
      : observedDirection === 'unclear'
        ? 'manual_review'
        : 'fail';
    return { step, observedDirection, result, faceCount: faces.length };
  });
  const sequence = checks.some((check) => check.result === 'fail')
    ? 'failed'
    : checks.every((check) => check.result === 'pass')
      ? 'passed'
      : 'manual_review';
  return { checks, sequence };
}

// Requires two consecutive server-detected frames for each requested pose, in order.
function evaluateMovementRecording(frameDetections) {
  const faces = frameDetections.map((frame) => frame.faces || []);
  const baselineFace = faces.find((frameFaces) => frameFaces.length === 1
    && expectedDirection('straight', facePose(frameFaces[0]), null) === 'straight');
  const baseline = baselineFace ? facePose(baselineFace[0]) : null;
  const observed = faces.map((frameFaces) => {
    if (frameFaces.length !== 1) return 'unclear';
    const pose = facePose(frameFaces[0]);
    if (!pose || !baseline) return 'unclear';
    const horizontal = expectedDirection('left', pose, baseline);
    if (horizontal === 'left' || horizontal === 'right') return horizontal;
    const vertical = expectedDirection('up', pose, baseline);
    return vertical === 'up' || vertical === 'down' ? vertical : horizontal;
  });
  const checks = [];
  const representativeIndexes = [];
  let cursor = 0;
  for (const [stepIndex, step] of MOVEMENT_STEPS.entries()) {
    let found = -1;
    let outOfOrder = false;
    for (let index = cursor; index < observed.length - 1; index += 1) {
      if (observed[index] === step && observed[index + 1] === step) {
        found = index;
        break;
      }
      const directionIndex = MOVEMENT_STEPS.indexOf(observed[index]);
      if (directionIndex > stepIndex) {
        outOfOrder = true;
        break;
      }
    }
    const result = found >= 0 ? 'pass' : outOfOrder ? 'fail' : 'manual_review';
    checks.push({
      step,
      observedDirection: found >= 0 ? step : outOfOrder ? observed[cursor] : 'unclear',
      result,
      faceCount: found >= 0 ? 1 : (faces[cursor] || []).length,
    });
    representativeIndexes.push(found >= 0 ? found : 0);
    if (found >= 0) cursor = found + 2;
  }
  const multipleFacesAt = faces.findIndex((frameFaces) => frameFaces.length > 1);
  if (multipleFacesAt >= 0) {
    const affectedCheck = Math.min(
      checks.length - 1,
      Math.floor((multipleFacesAt / Math.max(1, faces.length)) * checks.length),
    );
    checks[affectedCheck] = {
      ...checks[affectedCheck],
      observedDirection: 'unclear',
      result: 'fail',
      faceCount: faces[multipleFacesAt].length,
    };
  }
  const missingFaceAt = faces.findIndex((frameFaces) => frameFaces.length === 0);
  if (missingFaceAt >= 0 && multipleFacesAt < 0) {
    const affectedCheck = Math.min(
      checks.length - 1,
      Math.floor((missingFaceAt / Math.max(1, faces.length)) * checks.length),
    );
    const unclearCheck = checks.findIndex((check) => check.result === 'fail');
    const checkIndex = unclearCheck >= 0 ? unclearCheck : affectedCheck;
    checks[checkIndex] = {
      ...checks[checkIndex],
      observedDirection: 'unclear',
      result: 'manual_review',
      faceCount: unclearCheck >= 0 ? checks[checkIndex].faceCount : 0,
    };
  }
  return {
    checks,
    sequence: checks.some((check) => check.result === 'fail')
      ? 'failed'
      : checks.every((check) => check.result === 'pass')
        ? 'passed'
        : 'manual_review',
    representativeIndexes,
  };
}

function solveLinearSystem(matrix, vector) {
  const size = vector.length;
  const rows = matrix.map((row, index) => [...row, vector[index]]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    }
    if (Math.abs(rows[pivot][column]) < 1e-9) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const divisor = rows[column][column];
    for (let entry = column; entry <= size; entry += 1) rows[column][entry] /= divisor;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = rows[row][column];
      for (let entry = column; entry <= size; entry += 1) {
        rows[row][entry] -= factor * rows[column][entry];
      }
    }
  }
  return rows.map((row) => row[size]);
}

function alignFace(image, face) {
  const destination = [
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041],
  ];
  const source = face.landmarks;
  if (source.length !== 5) return null;
  const sourceMean = source.reduce((mean, point) => ({
    x: mean.x + point.x / 5,
    y: mean.y + point.y / 5,
  }), { x: 0, y: 0 });
  const destinationMean = destination.reduce((mean, point) => ({
    x: mean.x + point[0] / 5,
    y: mean.y + point[1] / 5,
  }), { x: 0, y: 0 });
  let denominator = 0;
  let a = 0;
  let b = 0;
  for (let index = 0; index < 5; index += 1) {
    const x = source[index].x - sourceMean.x;
    const y = source[index].y - sourceMean.y;
    const targetX = destination[index][0] - destinationMean.x;
    const targetY = destination[index][1] - destinationMean.y;
    denominator += x * x + y * y;
    a += x * targetX + y * targetY;
    b += x * targetY - y * targetX;
  }
  if (denominator < 1e-6) return null;
  a /= denominator;
  b /= denominator;
  const translateX = destinationMean.x - a * sourceMean.x + b * sourceMean.y;
  const translateY = destinationMean.y - b * sourceMean.x - a * sourceMean.y;
  const scaleSquared = a * a + b * b;
  if (scaleSquared < 1e-9) return null;
  const aligned = Buffer.alloc(112 * 112 * 3);
  for (let y = 0; y < 112; y += 1) {
    for (let x = 0; x < 112; x += 1) {
      const centeredX = x - translateX;
      const centeredY = y - translateY;
      const sourceX = (a * centeredX + b * centeredY) / scaleSquared;
      const sourceY = (-b * centeredX + a * centeredY) / scaleSquared;
      const x0 = Math.floor(sourceX);
      const y0 = Math.floor(sourceY);
      const x1 = x0 + 1;
      const y1 = y0 + 1;
      const dx = sourceX - x0;
      const dy = sourceY - y0;
      for (let channel = 0; channel < 3; channel += 1) {
        const sample = (sx, sy) => {
          if (sx < 0 || sy < 0 || sx >= image.width || sy >= image.height) return 0;
          return image.data[(sy * image.width + sx) * 3 + channel];
        };
        const value = sample(x0, y0) * (1 - dx) * (1 - dy)
          + sample(x1, y0) * dx * (1 - dy)
          + sample(x0, y1) * (1 - dx) * dy
          + sample(x1, y1) * dx * dy;
        aligned[(y * 112 + x) * 3 + channel] = Math.round(value);
      }
    }
  }
  return aligned;
}

async function getFaceFeature(image, face, recognizer) {
  const aligned = alignFace(image, face);
  if (!aligned) return null;
  const data = new Float32Array(112 * 112 * 3);
  const planeSize = 112 * 112;
  for (let pixel = 0; pixel < planeSize; pixel += 1) {
    const offset = pixel * 3;
    data[pixel] = aligned[offset];
    data[planeSize + pixel] = aligned[offset + 1];
    data[planeSize * 2 + pixel] = aligned[offset + 2];
  }
  const input = new ort.Tensor('float32', data, [1, 3, 112, 112]);
  const output = await recognizer.run({ data: input });
  const feature = Array.from(output.fc1.data);
  const norm = Math.hypot(...feature);
  return norm > 0 && Number.isFinite(norm) ? feature.map((value) => value / norm) : null;
}

function cosineSimilarity(left, right) {
  if (!left || !right || left.length !== right.length) return null;
  return left.reduce((total, value, index) => total + value * right[index], 0);
}

async function recognizeDocument(file, worker) {
  const normalized = await sharp(file.buffer, { limitInputPixels: 24000000 })
    .rotate()
    .removeAlpha()
    .resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
    .jpeg()
    .toBuffer();
  const result = await worker.recognize(normalized);
  return {
    text: result.data.text || '',
    confidence: Number.isFinite(result.data.confidence) ? result.data.confidence : null,
  };
}

function normalizeName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDates(text) {
  const dates = new Set();
  const patterns = [
    /\b(19|20)\d{2}[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/g,
    /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](19|20)\d{2}\b/g,
    /\b(0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])[-/.](19|20)\d{2}\b/g,
  ];
  patterns.forEach((pattern, patternIndex) => {
    for (const match of String(text || '').matchAll(pattern)) {
      const parts = match[0].split(/[-/.]/).map(Number);
      const [year, month, day] = patternIndex === 0
        ? parts
        : patternIndex === 1
          ? [parts[2], parts[1], parts[0]]
          : [parts[2], parts[0], parts[1]];
      const date = new Date(Date.UTC(year, month - 1, day));
      if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1
        && date.getUTCDate() === day) {
        dates.add(date.toISOString().slice(0, 10));
      }
    }
  });
  return dates;
}

function containsExpectedName(ocrText, expectedName) {
  const expected = normalizeName(expectedName).split(' ').filter(Boolean);
  const observed = normalizeName(ocrText);
  return expected.length > 0 && expected.every((token) => observed.includes(token));
}

function compareBirthDate(ocrText, birthDate) {
  if (!birthDate) return 'not_available';
  const expected = new Date(birthDate);
  if (Number.isNaN(expected.getTime())) return 'not_available';
  const expectedText = expected.toISOString().slice(0, 10);
  const lines = String(ocrText || '').split(/\r?\n/);
  const birthLines = lines.filter((line) => /\b(dob|birth|born|date of birth)\b/i.test(line));
  if (!birthLines.length) return 'not_found';
  const dates = new Set(birthLines.flatMap((line) => [...extractDates(line)]));
  if (!dates.size) return 'not_found';
  return dates.has(expectedText) ? 'match' : 'mismatch';
}

function buildDocumentCheck(key, ocr, name, birthDate, portraitFaces, similarity, method) {
  const textFound = ocr.text.trim().length >= 5;
  const faceComparison = method === 'supporting_documents'
    ? 'not_applicable'
    : similarity === null
      ? 'unavailable'
      : similarity >= SFACE_COSINE_THRESHOLD
        ? 'similarity_supports_match'
        : 'possible_mismatch';
  return {
    evidenceKey: key,
    ocrStatus: textFound ? 'text_found' : 'little_or_no_text',
    ocrTextConfidence: ocr.confidence,
    nameMatch: !textFound
      ? 'not_found'
      : containsExpectedName(ocr.text, name)
        ? 'match'
        : 'not_found',
    birthDateMatch: textFound ? compareBirthDate(ocr.text, birthDate) : 'not_found',
    portraitFaceCount: portraitFaces.length,
    faceSimilarity: similarity,
    faceComparison,
  };
}

function addAnalysisFindings(findings, movement, presentationChecks, documentChecks, method) {
  if (movement.sequence !== 'passed') {
    findings.push({
      code: 'movement_sequence_needs_review',
      severity: movement.sequence === 'failed' ? 'high' : 'review',
      description: 'The server-side image analysis did not confirm every requested head movement.',
    });
  }
  if (presentationChecks.some((check) => check.finding === 'spoof_like')) {
    findings.push({
      code: 'presentation_attack_signal',
      severity: 'high',
      description: 'The presentation-attack model reported a spoof-like signal. This is not a definitive finding.',
    });
  } else if (presentationChecks.some((check) => check.finding === 'uncertain')) {
    findings.push({
      code: 'presentation_attack_uncertain',
      severity: 'review',
      description: 'The presentation-attack model could not classify all face images.',
    });
  } else {
    findings.push({
      code: 'presentation_attack_no_signal',
      severity: 'info',
      description: 'No spoof-like signal was reported. This model result does not prove a live person was present.',
    });
  }
  for (const check of documentChecks) {
    if (check.ocrStatus !== 'text_found' || check.nameMatch !== 'match'
      || check.birthDateMatch === 'not_found' || check.birthDateMatch === 'mismatch') {
      findings.push({
        code: `document_${check.evidenceKey}_needs_review`,
        severity: check.birthDateMatch === 'mismatch' ? 'high' : 'review',
        description: `The ${check.evidenceKey} image requires human review of its readable name and date-of-birth details.`,
      });
    }
    if (method === 'identity_document' && check.evidenceKey === 'front'
      && check.faceComparison !== 'similarity_supports_match') {
      findings.push({
        code: 'portrait_comparison_needs_review',
        severity: check.faceComparison === 'possible_mismatch' ? 'high' : 'review',
        description: 'The ID portrait comparison is advisory and needs direct human inspection.',
      });
    }
  }
}

async function analyzeIdentitySubmission({ documentEntries, user, profile, method, faceRecording }) {
  const decodedRecording = await decodeIdentityVideo(faceRecording);
  const [models, worker] = await Promise.all([loadModelSessions(), loadOcrWorker()]);
  const images = new Map();
  for (const [file, , key] of documentEntries) {
    images.set(key, await decodeImage(file, !FACE_EVIDENCE_KEYS.includes(key)));
  }

  const faceVideoFrames = [];
  for (const file of decodedRecording.frames) {
    const image = await decodeImage(file);
    faceVideoFrames.push({ image, faces: await detectFaces(image, models.detector) });
  }
  const faceDetections = new Map();
  faceDetections.set('selfie', await detectFaces(images.get('selfie'), models.detector));
  const documentKeys = method === 'identity_document'
    ? ['front', 'back']
    : ['supportingOne', 'supportingTwo'];
  for (const key of documentKeys) {
    faceDetections.set(key, await detectFaces(images.get(key), models.detector));
  }
  const movement = evaluateMovementRecording(faceVideoFrames);
  const presentationChecks = [];
  const representativeIndexes = movement.representativeIndexes;
  const videoRepresentatives = representativeIndexes.map((index) => (
    faceVideoFrames[Math.min(index, faceVideoFrames.length - 1)]
  ));
  for (const [index, key] of ['selfie', ...MOVEMENT_STEPS.map(() => 'face_video')].entries()) {
    const image = index === 0 ? images.get('selfie') : videoRepresentatives[index - 1].image;
    const faces = index === 0 ? faceDetections.get('selfie') : videoRepresentatives[index - 1].faces;
    presentationChecks.push({
      evidenceKey: key,
      finding: faces.length === 1
        ? await getPresentationFinding(image, faces[0], models.presentationAttack)
        : 'uncertain',
    });
  }
  const ocrResults = new Map();
  for (const key of documentKeys) {
    const file = documentEntries.find((entry) => entry[2] === key)[0];
    ocrResults.set(key, await recognizeDocument(file, worker));
  }

  const selfieFaces = faceDetections.get('selfie') || [];
  const selfieFeature = selfieFaces.length === 1
    ? await getFaceFeature(images.get('selfie'), selfieFaces[0], models.recognizer)
    : null;
  const documentChecks = [];
  for (const key of documentKeys) {
    const portraitFaces = faceDetections.get(key) || [];
    const portraitFeature = method === 'identity_document' && portraitFaces.length === 1
      ? await getFaceFeature(images.get(key), portraitFaces[0], models.recognizer)
      : null;
    const similarity = method === 'identity_document'
      ? cosineSimilarity(selfieFeature, portraitFeature)
      : null;
    documentChecks.push(buildDocumentCheck(
      key,
      ocrResults.get(key),
      user.name,
      profile.birthDate,
      portraitFaces,
      similarity,
      method,
    ));
  }

  const findings = [];
  addAnalysisFindings(findings, movement, presentationChecks, documentChecks, method);
  if (selfieFaces.length !== 1) {
    findings.push({
      code: 'selfie_face_count_needs_review',
      severity: 'review',
      description: 'The submitted face image did not contain exactly one detectable face.',
    });
  }
  const ocrText = documentKeys
    .map((key) => `--- ${key} ---\n${ocrResults.get(key).text}`)
    .join('\n\n');
  return {
    modelVersions: { ...MODEL_VERSIONS },
    movement,
    recordingDuration: decodedRecording.duration,
    presentationChecks,
    presentationAttackFinding: presentationChecks.some((check) => check.finding === 'spoof_like')
      ? 'spoof_signal'
      : presentationChecks.every((check) => check.finding === 'real_like')
        ? 'no_spoof_signal'
        : 'manual_review',
    documentChecks,
    findings,
    ocrText,
  };
}

// Releases cached local models and OCR worker resources during server shutdown.
async function closeIdentityAnalysis() {
  const cleanupErrors = [];
  const modelSessions = modelSessionsPromise;
  const ocrWorker = ocrWorkerPromise;
  modelSessionsPromise = null;
  ocrWorkerPromise = null;

  if (modelSessions) {
    try {
      const models = await modelSessions;
      const releases = await Promise.allSettled(
        Object.values(models).map((session) => session.release()),
      );
      cleanupErrors.push(...releases
        .filter((result) => result.status === 'rejected')
        .map((result) => result.reason));
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  if (ocrWorker) {
    try {
      const worker = await ocrWorker;
      await worker.terminate();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  if (cleanupErrors.length) {
    throw new AggregateError(cleanupErrors, 'Unable to release all identity analysis resources.');
  }
}

module.exports = {
  MODEL_VERSIONS,
  analyzeIdentitySubmission,
  closeIdentityAnalysis,
  decodeImage,
  detectFaces,
  compareBirthDate,
  containsExpectedName,
  extractDates,
  evaluateMovementEvidence,
  evaluateMovementRecording,
  decodeIdentityVideo,
  isIdentityAnalysisConfigured,
};
