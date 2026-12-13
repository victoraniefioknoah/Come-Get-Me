// Runs face landmarks locally, suppresses vendor metrics, and checks image quality.
let landmarkerPromise;
let metricsFetchInstalled = false;

function suppressMetricsTransport() {
  if (metricsFetchInstalled) return;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (resource, options) => {
    const requestUrl = typeof resource === 'string' ? resource : resource.url;
    if (requestUrl) {
      const url = new URL(requestUrl, window.location.href);
      if (url.origin === 'https://odml.pa.googleapis.com' && url.pathname === '/v1/log') {
        // The SDK handles this abort as a cancelled send; no metrics request leaves the browser.
        return Promise.reject(new DOMException('Performance telemetry is disabled by this application.', 'AbortError'));
      }
    }
    return nativeFetch(resource, options);
  };
  metricsFetchInstalled = true;
}

export async function createFaceLandmarker() {
  if (!landmarkerPromise) {
    suppressMetricsTransport();
    landmarkerPromise = (async () => {
      const { FaceLandmarker, FilesetResolver } = await import('/vendor/mediapipe/vision_bundle.mjs');
      const fileset = await FilesetResolver.forVisionTasks('/vendor/mediapipe/wasm');
      // The WASM logger routes this informational CPU-delegate line through console.error.
      const originalConsoleError = console.error;
      console.error = function logMediaPipeMessages(...args) {
        if (args.length === 1 && args[0] === 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.') {
          console.info(args[0]);
          return;
        }
        originalConsoleError.apply(console, args);
      };
      try {
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: '/assets/models/face_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numFaces: 2,
          minFaceDetectionConfidence: 0.6,
          minFacePresenceConfidence: 0.6,
          minTrackingConfidence: 0.6,
          outputFacialTransformationMatrixes: true,
        });
      } finally {
        console.error = originalConsoleError;
      }
    })().catch((error) => {
      landmarkerPromise = null;
      throw error;
    });
  }
  return landmarkerPromise;
}

export function readHeadPose(result) {
  const matrix = result && result.facialTransformationMatrixes
    && result.facialTransformationMatrixes[0]
    && result.facialTransformationMatrixes[0].data;
  if (!matrix || matrix.length < 16) return null;
  const yaw = Math.atan2(matrix[8], matrix[10]);
  const pitch = Math.atan2(-matrix[9], Math.hypot(matrix[8], matrix[10]));
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return null;
  return { yaw, pitch };
}

export function matchesPose(challenge, pose) {
  if (!pose) return false;
  if (challenge === 'straight') return Math.abs(pose.yaw) < 0.22 && Math.abs(pose.pitch) < 0.22;
  if (challenge === 'left') return pose.yaw < -0.18;
  if (challenge === 'right') return pose.yaw > 0.18;
  if (challenge === 'up') return pose.pitch < -0.15;
  if (challenge === 'down') return pose.pitch > 0.15;
  return false;
}

export function checkFrameLighting(video, canvas) {
  if (!video.videoWidth || !video.videoHeight) return 'waiting';
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return 'unavailable';
  canvas.width = 32;
  canvas.height = 18;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let total = 0;
  for (let index = 0; index < data.length; index += 4) {
    total += data[index] * 0.2126 + data[index + 1] * 0.7152 + data[index + 2] * 0.0722;
  }
  const average = total / (data.length / 4);
  if (average < 38) return 'dark';
  if (average > 248) return 'bright';
  return 'good';
}

export async function inspectDocumentImage(file) {
  if (!file || file.size > 5 * 1024 * 1024) {
    throw new Error('Each document image must be 5 MB or less.');
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP image.');
  }
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be opened. Choose another image.');
  }
  try {
    if (image.width < 500 || image.height < 300) {
      throw new Error('This image is too small to review. Choose a clear image at least 500 by 300 pixels.');
    }
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Image quality could not be checked in this browser.');
    canvas.width = 32;
    canvas.height = 32;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let total = 0;
    for (let index = 0; index < data.length; index += 4) {
      total += data[index] * 0.2126 + data[index + 1] * 0.7152 + data[index + 2] * 0.0722;
    }
    const average = total / (data.length / 4);
    if (average < 28) throw new Error('This image is too dark to review. Retake it in brighter light.');
    if (average > 250) throw new Error('This image appears overexposed. Reduce glare and retake it.');
  } finally {
    image.close();
  }
  return file;
}
