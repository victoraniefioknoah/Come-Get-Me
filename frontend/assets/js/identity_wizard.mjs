// Guides face prompts while recording a continuous camera clip for server-side analysis.
import {
  checkFrameLighting,
  createFaceLandmarker,
  inspectDocumentImage,
  matchesPose,
  readHeadPose,
} from './identity_liveness.mjs';

const FACE_CHALLENGES = [
  ['straight', 'Look straight ahead', null],
  ['right', 'Move right', 'right'],
  ['left', 'Move left', 'left'],
  ['up', 'Look up', 'up'],
  ['down', 'Look down', 'down'],
  ['straight', 'Look straight ahead', null],
];
const DEFAULT_FACE_PROMPT = 'Look straight ahead';
const POSE_HOLD_FRAME_COUNT = 15;

export function createIdentityWizard(form, { request, onBackToProfile, onContinue, onStatusChange }) {
  const panels = [...form.querySelectorAll('[data-verification-panel]')];
  const summary = form.querySelector('[data-verification-summary]');
  const documentType = form.querySelector('[data-identity-document-type]');
  const supportingTypes = form.querySelector('[data-identity-supporting-fields]');
  const supportingOneType = form.querySelector('[data-supporting-one-type]');
  const supportingTwoType = form.querySelector('[data-supporting-two-type]');
  const attestation = form.querySelector('[data-identity-document-attestation]');
  const consent = form.querySelector('[data-identity-verification-consent]');
  const submitButton = form.querySelector('[data-identity-submit]');
  const refreshButton = form.querySelector('[data-identity-refresh]');
  const continueButton = form.querySelector('[data-identity-continue]');
  const reviewHeading = form.querySelector('[data-review-heading]');
  const reviewDescription = form.querySelector('[data-review-description]');
  const reviewFields = form.querySelector('[data-verification-review-fields]');
  const faceStatus = form.querySelector('[data-face-verification-status]');
  const submitStatus = form.querySelector('[data-face-submit-status]');
  const faceCamera = form.querySelector('[data-identity-camera]');
  const facePlaceholder = form.querySelector('[data-face-placeholder]');
  const faceCanvas = form.querySelector('[data-identity-capture-canvas]');
  const facePreview = form.querySelector('[data-identity-selfie-preview]');
  const faceRetryButton = form.querySelector('[data-face-retry]');
  const faceContinueButton = form.querySelector('[data-face-continue]');
  const faceArrows = [...form.querySelectorAll('[data-face-arrow]')];
  const documentCamera = form.querySelector('[data-document-camera]');
  const documentCanvas = form.querySelector('[data-document-capture-canvas]');
  const documentPreview = form.querySelector('[data-document-preview]');
  const documentStartButton = form.querySelector('[data-document-start-camera]');
  const documentCaptureButton = form.querySelector('[data-document-capture]');
  const documentRetakeButton = form.querySelector('[data-document-retake]');
  const documentFileInput = form.querySelector('[data-identity-document-file]');
  const documentFileName = form.querySelector('[data-document-file-name]');
  const documentCaptureStatus = form.querySelector('[data-document-capture-status]');
  const documentHeading = form.querySelector('[data-document-side-heading]');
  const documentGuidance = form.querySelector('[data-document-guidance]');
  const documentNextButton = form.querySelector('[data-document-next]');
  const documentPreviousButton = form.querySelector('[data-document-previous]');
  const documentReviewButton = form.querySelector('[data-document-review]');
  const reviewSelfie = form.querySelector('[data-review-selfie]');
  const reviewFaceRecording = form.querySelector('[data-review-face-recording]');
  const reviewFirstDocument = form.querySelector('[data-review-first-document]');
  const reviewSecondDocument = form.querySelector('[data-review-second-document]');
  const reviewFirstLabel = form.querySelector('[data-review-first-label]');
  const reviewSecondLabel = form.querySelector('[data-review-second-label]');

  let state = {
    phoneEnabled: false,
    phoneVerified: false,
    faceEnabled: false,
    faceVerified: false,
    identityStatus: 'not_started',
    identityReason: '',
  };
  let activePanel = 'intro';
  let faceLandmarker = null;
  let faceStream = null;
  let faceRecorder = null;
  let faceRecordingSession = null;
  let faceRecordingFile = null;
  let faceRecordingUrl = '';
  let faceRecordingStartedAt = 0;
  let documentStream = null;
  let faceFrameRequest = 0;
  let lastFaceInferenceAt = 0;
  let faceStableFrames = 0;
  let challengeIndex = 0;
  let capturedSelfie = null;
  let identityChallenge = null;
  let faceCaptureInProgress = false;
  let selfieUrl = '';
  let documentImages = [null, null];
  let documentUrls = ['', ''];
  let documentIndex = 0;
  let startRequestId = 0;
  let faceStartInProgress = false;
  let documentStartRequestId = 0;
  let previousDocumentType = documentType.value;

  function isLocked() {
    return !state.faceEnabled || state.faceVerified || state.identityStatus === 'pending';
  }

  function renderStatus() {
    const messages = {
      not_started: 'No verification has been submitted.',
      pending: 'Your verification has been submitted and is being reviewed. Your profile stays hidden until it is complete.',
      approved: 'Your verification is complete.',
      rejected: `Your verification was not approved${state.identityReason ? `: ${state.identityReason.replace(/_/g, ' ')}.` : '.'} You can submit again.`,
      expired: 'Your previous submission expired and was deleted. You can submit again.',
    };
    summary.textContent = state.faceEnabled
      ? messages[state.identityStatus] || messages.not_started
      : 'Verification is temporarily unavailable. Please try again later.';
    const alreadySubmitted = state.identityStatus === 'pending' || state.identityStatus === 'approved';
    reviewHeading.textContent = state.identityStatus === 'pending'
      ? 'Verification submitted'
      : state.identityStatus === 'approved'
        ? 'Verification complete'
        : 'Review and submit';
    reviewDescription.textContent = alreadySubmitted
      ? 'Your verification images are protected and are not shown here after submission.'
      : 'Review your face recording and each document image before submitting.';
    reviewFields.hidden = alreadySubmitted;
    submitButton.hidden = alreadySubmitted;
    refreshButton.hidden = state.identityStatus !== 'pending';
    continueButton.hidden = !alreadySubmitted;
    submitButton.disabled = isLocked();
    refreshButton.disabled = !state.faceEnabled;
    faceRetryButton.disabled = isLocked();
    documentType.disabled = isLocked();
    [supportingOneType, supportingTwoType, attestation, consent]
      .forEach((control) => { control.disabled = isLocked(); });
    const unavailableMessage = 'Verification is temporarily unavailable. Please try again later.';
    if (!state.faceEnabled) faceStatus.textContent = unavailableMessage;
    else if (faceStatus.textContent === unavailableMessage) {
      faceStatus.textContent = DEFAULT_FACE_PROMPT;
    }
    onStatusChange({ ...state });
  }

  function renderChallengeProgress() {
    const challenge = FACE_CHALLENGES[challengeIndex];
    const direction = challenge && challenge[2];
    faceArrows.forEach((arrow) => {
      arrow.hidden = !faceStream || arrow.dataset.faceArrow !== direction;
    });
    if (challenge) faceStatus.textContent = challenge[1];
  }

  function revokeUrl(url) {
    if (url) URL.revokeObjectURL(url);
  }

  function stopFaceCamera({ discardRecording = true } = {}) {
    startRequestId += 1;
    if (faceFrameRequest) cancelAnimationFrame(faceFrameRequest);
    faceFrameRequest = 0;
    if (faceRecorder && faceRecorder.state !== 'inactive') {
      if (faceRecordingSession) faceRecordingSession.discarded = discardRecording;
      faceRecorder.stop();
    }
    if (faceStream) faceStream.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    faceStream = null;
    faceCamera.srcObject = null;
    faceCamera.hidden = true;
    facePlaceholder.hidden = Boolean(capturedSelfie);
    faceContinueButton.hidden = !capturedSelfie;
    faceRetryButton.hidden = !capturedSelfie && challengeIndex === 0;
    renderChallengeProgress();
  }

  function stopDocumentCamera() {
    documentStartRequestId += 1;
    if (documentStream) documentStream.getTracks().forEach((track) => track.stop());
    documentStream = null;
    documentCamera.srcObject = null;
    documentCamera.hidden = true;
    documentCaptureButton.hidden = true;
    documentStartButton.hidden = Boolean(documentImages[documentIndex]);
    documentStartButton.disabled = false;
  }

  function setPanel(panelName) {
    const shouldStartFaceCheck = panelName === 'face' && activePanel !== 'face' && !capturedSelfie;
    if (activePanel === 'face' && panelName !== 'face') stopFaceCamera();
    if (activePanel === 'capture' && panelName !== 'capture') stopDocumentCamera();
    activePanel = panelName;
    document.body.classList.toggle('identity-face-active', panelName === 'face');
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.verificationPanel !== panelName;
    });
    if (panelName === 'capture') renderDocumentCapture();
    if (panelName === 'review') renderReviewEvidence();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (shouldStartFaceCheck && state.faceEnabled) void startFaceCheck();
  }

  function enter() {
    setPanel(state.identityStatus === 'pending' || state.identityStatus === 'approved' ? 'review' : 'intro');
  }

  function leave() {
    stopFaceCamera();
    stopDocumentCamera();
    startRequestId += 1;
    document.body.classList.remove('identity-face-active');
  }

  async function refreshIdentityStatus() {
    refreshButton.disabled = true;
    submitStatus.textContent = 'Refreshing verification status…';
    try {
      const verification = await request('/api/profiles/me/verification');
      state = {
        phoneEnabled: verification.phoneEnabled,
        phoneVerified: verification.phoneVerified,
        faceEnabled: verification.faceEnabled,
        faceVerified: verification.faceVerified,
        identityStatus: verification.identityStatus || 'not_started',
        identityReason: verification.identityReason || '',
      };
      renderStatus();
      submitStatus.textContent = state.identityStatus === 'pending'
        ? 'Your verification has been submitted and is being reviewed.'
        : state.identityStatus === 'approved'
          ? 'Your verification is complete.'
          : 'Verification status updated.';
    } catch (error) {
      submitStatus.textContent = error.message || 'We could not refresh verification status.';
    } finally {
      refreshButton.disabled = !state.faceEnabled;
    }
  }

  function captureCanvasFrame(video, canvas) {
    if (!video.videoWidth || !video.videoHeight) {
      throw new Error('Wait for the camera preview before capturing.');
    }
    const scale = Math.min(1, 1280 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot capture an image.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('The image could not be prepared. Please try again.'));
      }, 'image/jpeg', 0.9);
    });
  }

  async function finishFaceCheck() {
    try {
      faceStatus.textContent = 'Almost done…';
      const blob = await captureCanvasFrame(faceCamera, faceCanvas);
      capturedSelfie = new File([blob], 'face-verification.jpg', { type: 'image/jpeg' });
      revokeUrl(selfieUrl);
      selfieUrl = URL.createObjectURL(blob);
      facePreview.src = selfieUrl;
      facePreview.hidden = false;
      const minimumDurationWait = Math.max(0, 8000 - (Date.now() - faceRecordingStartedAt));
      if (minimumDurationWait) {
        faceStatus.textContent = 'Hold still for a moment…';
        await new Promise((resolve) => setTimeout(resolve, minimumDurationWait));
      }
      await finishFaceRecording();
      faceStatus.textContent = 'Done';
      faceContinueButton.hidden = false;
      faceRetryButton.hidden = false;
      stopFaceCamera({ discardRecording: false });
    } catch (error) {
      faceStatus.textContent = error.message || 'The face recording could not be captured.';
      faceRetryButton.hidden = false;
      stopFaceCamera();
    }
  }

  function finishFaceRecording() {
    const session = faceRecordingSession;
    if (!session || session.recorder.state === 'inactive') {
      throw new Error('The face recording stopped unexpectedly. Retry the face check.');
    }
    if (session.error) {
      throw new Error('The camera recording was interrupted or exceeded its size limit. Retry the face check.');
    }
    session.discarded = false;
    session.recorder.stop();
    return session.stopped.then(() => {
      if (faceRecordingSession !== session || !session.file || session.error) {
        throw new Error('The face recording could not be saved. Retry the face check.');
      }
      faceRecorder = null;
      faceRecordingFile = session.file;
      return faceRecordingFile;
    });
  }

  function startFaceRecording(stream) {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Continuous camera recording is not supported in this browser.');
    }
    const mimeType = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4']
      .find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('This browser cannot record MP4 or WebM video.');

    faceRecordingFile = null;
    faceRecordingStartedAt = Date.now();
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 600_000 });
    const session = { recorder, chunks: [], discarded: false, error: false, file: null };
    faceRecorder = recorder;
    faceRecordingSession = session;
    session.stopped = new Promise((resolve) => {
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) session.chunks.push(event.data);
        const total = session.chunks.reduce((sum, chunk) => sum + chunk.size, 0);
        if (total > 8 * 1024 * 1024) {
          session.error = true;
          faceStatus.textContent = 'Recording limit reached. Try again.';
          faceRetryButton.hidden = false;
          if (faceRecordingSession === session) stopFaceCamera();
        }
      });
      recorder.addEventListener('error', () => {
        session.error = true;
        resolve();
      });
      recorder.addEventListener('stop', () => {
        if (!session.discarded && !session.error && session.chunks.length) {
          const blob = new Blob(session.chunks, { type: recorder.mimeType });
          if (blob.size <= 8 * 1024 * 1024) {
            session.file = new File([blob], 'face-verification-recording', { type: blob.type });
          } else {
            session.error = true;
          }
        }
        resolve();
      }, { once: true });
    });
    for (const track of stream.getVideoTracks()) {
      track.onended = () => {
        if (faceStream === stream && activePanel === 'face') {
          session.error = true;
          faceStatus.textContent = 'Camera stopped. Try again.';
          faceRetryButton.hidden = false;
          stopFaceCamera();
        }
      };
    }
    faceRecorder.start(1000);
  }

  function processFaceFrame() {
    if (activePanel !== 'face' || !faceStream || !faceLandmarker) return;
    faceFrameRequest = requestAnimationFrame(processFaceFrame);
    if (faceCaptureInProgress) return;
    if (document.visibilityState === 'hidden' || faceCamera.readyState < 2) return;
    const now = performance.now();
    if (now - lastFaceInferenceAt < 180) return;
    lastFaceInferenceAt = now;
    if (checkFrameLighting(faceCamera, faceCanvas) !== 'good') {
      faceStableFrames = 0;
      return;
    }
    try {
      const result = faceLandmarker.detectForVideo(faceCamera, now);
      if (!result.faceLandmarks.length) {
        faceStableFrames = 0;
        return;
      }
      if (result.faceLandmarks.length > 1) {
        faceStableFrames = 0;
        return;
      }
      const pose = readHeadPose(result);
      if (!pose) {
        faceStableFrames = 0;
        return;
      }
      if (challengeIndex >= FACE_CHALLENGES.length) return;
      const [challenge] = FACE_CHALLENGES[challengeIndex];
      if (matchesPose(challenge, pose)) {
        faceStableFrames += 1;
      } else {
        faceStableFrames = 0;
      }
      if (faceStableFrames < POSE_HOLD_FRAME_COUNT) return;
      faceCaptureInProgress = true;
      Promise.resolve().then(() => {
        challengeIndex += 1;
        faceStableFrames = 0;
        renderChallengeProgress();
        if (challengeIndex === FACE_CHALLENGES.length) {
          faceStatus.textContent = 'Almost done…';
          finishFaceCheck();
          return;
        }
      }).catch((error) => {
        faceStatus.textContent = 'Face check failed. Try again.';
        faceRetryButton.hidden = false;
        stopFaceCamera();
      }).finally(() => {
        faceCaptureInProgress = false;
      });
    } catch (error) {
      stopFaceCamera();
      faceStatus.textContent = 'Face check failed. Try again.';
      faceRetryButton.hidden = false;
    }
  }

  async function startFaceCheck() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      faceStatus.textContent = 'Camera unavailable.';
      faceRetryButton.hidden = false;
      return;
    }
    const requestId = ++startRequestId;
    faceStartInProgress = true;
    faceRetryButton.hidden = true;
    faceStatus.textContent = FACE_CHALLENGES[challengeIndex][1];
    try {
      faceRecordingFile = null;
      faceRecordingSession = null;
      challengeIndex = 0;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 720 },
          height: { ideal: 1280 },
          aspectRatio: { ideal: 9 / 16 },
        },
      });
      if (requestId !== startRequestId || activePanel !== 'face' || document.visibilityState === 'hidden') {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      faceStream = stream;
      faceCamera.srcObject = stream;
      faceCamera.hidden = false;
      facePlaceholder.hidden = true;
      renderChallengeProgress();
      await faceCamera.play();
      startFaceRecording(stream);
      faceStableFrames = 0;
      faceCaptureInProgress = false;
      lastFaceInferenceAt = 0;
      const [challenge, landmarker] = await Promise.all([
        request('/api/profiles/me/identity-challenge', { method: 'POST' }),
        faceLandmarker ? Promise.resolve(faceLandmarker) : createFaceLandmarker(),
      ]);
      if (requestId !== startRequestId || activePanel !== 'face' || document.visibilityState === 'hidden') return;
      if (!Array.isArray(challenge.steps)
        || challenge.steps.join(',') !== FACE_CHALLENGES.map(([step]) => step).join(',')) {
        throw new Error('Face check unavailable.');
      }
      identityChallenge = challenge;
      faceLandmarker = landmarker;
      faceFrameRequest = requestAnimationFrame(processFaceFrame);
    } catch (error) {
      if (requestId !== startRequestId || activePanel !== 'face') return;
      identityChallenge = null;
      stopFaceCamera();
      faceRetryButton.hidden = false;
      faceStatus.textContent = error.name === 'NotAllowedError'
        ? 'Allow camera access.'
        : error.name === 'NotFoundError'
          ? 'No camera found.'
          : error.name === 'NotReadableError'
            ? 'Camera unavailable.'
            : 'Face check unavailable.';
    } finally {
      faceStartInProgress = false;
    }
  }

  function resetFaceCheck() {
    stopFaceCamera();
    revokeUrl(faceRecordingUrl);
    faceRecordingUrl = '';
    faceRecordingFile = null;
    faceRecordingSession = null;
    revokeUrl(selfieUrl);
    selfieUrl = '';
    capturedSelfie = null;
    facePreview.removeAttribute('src');
    facePreview.hidden = true;
    facePlaceholder.hidden = false;
    faceContinueButton.hidden = true;
    faceRetryButton.hidden = true;
    challengeIndex = 0;
    identityChallenge = null;
    faceCaptureInProgress = false;
    faceStableFrames = 0;
    renderChallengeProgress();
    faceStatus.textContent = DEFAULT_FACE_PROMPT;
    void startFaceCheck();
  }

  function getDocumentLabels() {
    if (documentType.value === 'none') return ['Supporting document 1', 'Supporting document 2'];
    return ['Front of your document', 'Back of your document'];
  }

  function renderDocumentCapture() {
    const labels = getDocumentLabels();
    const file = documentImages[documentIndex];
    documentHeading.textContent = labels[documentIndex];
    documentGuidance.textContent = documentType.value === 'none'
      ? `Capture or choose a clear image of ${labels[documentIndex].toLowerCase()}. It must show your name or date of birth.`
      : `Capture or choose the ${documentIndex === 0 ? 'front' : 'back'} of your selected document. Keep all edges visible and text readable.`;
    documentPreviousButton.hidden = documentIndex === 0;
    documentNextButton.hidden = documentIndex !== 0 || !file;
    documentReviewButton.hidden = documentIndex !== 1 || !file || !documentImages[0];
    documentPreview.hidden = !file;
    documentRetakeButton.hidden = !file;
    documentStartButton.hidden = Boolean(file || documentStream);
    documentCaptureButton.hidden = !documentStream;
    documentFileName.textContent = file ? file.name : 'No image selected';
    if (file && documentUrls[documentIndex]) documentPreview.src = documentUrls[documentIndex];
    else documentPreview.removeAttribute('src');
    documentCaptureStatus.textContent = file
      ? 'Image quality checks passed. You can retake it before continuing.'
      : '';
  }

  function renderReviewEvidence() {
    const labels = getDocumentLabels();
    reviewFirstLabel.textContent = labels[0];
    reviewSecondLabel.textContent = labels[1];
    if (selfieUrl) reviewSelfie.src = selfieUrl;
    else reviewSelfie.removeAttribute('src');
    if (documentUrls[0]) reviewFirstDocument.src = documentUrls[0];
    else reviewFirstDocument.removeAttribute('src');
    if (documentUrls[1]) reviewSecondDocument.src = documentUrls[1];
    else reviewSecondDocument.removeAttribute('src');
    revokeUrl(faceRecordingUrl);
    faceRecordingUrl = faceRecordingFile ? URL.createObjectURL(faceRecordingFile) : '';
    if (faceRecordingUrl) reviewFaceRecording.src = faceRecordingUrl;
    else reviewFaceRecording.removeAttribute('src');
  }

  async function storeDocumentImage(file) {
    const validated = await inspectDocumentImage(file);
    const previousUrl = documentUrls[documentIndex];
    revokeUrl(previousUrl);
    documentImages[documentIndex] = validated;
    documentUrls[documentIndex] = URL.createObjectURL(validated);
    renderDocumentCapture();
  }

  async function startDocumentCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      documentCaptureStatus.textContent = 'Camera access requires HTTPS or localhost and a supported browser.';
      return;
    }
    documentStartButton.disabled = true;
    documentCaptureStatus.textContent = 'Opening the camera…';
    const requestId = ++documentStartRequestId;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      if (requestId !== documentStartRequestId || activePanel !== 'capture' || document.visibilityState === 'hidden') {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      documentStream = stream;
      documentCamera.srcObject = documentStream;
      documentCamera.hidden = false;
      await documentCamera.play();
      documentStartButton.hidden = true;
      documentCaptureButton.hidden = false;
      documentCaptureStatus.textContent = 'Frame the whole document, then capture it.';
    } catch (error) {
      stopDocumentCamera();
      documentCaptureStatus.textContent = error.name === 'NotAllowedError'
        ? 'Camera permission was denied. You can choose an image instead.'
        : error.name === 'NotFoundError'
          ? 'No camera was found. You can choose an image instead.'
          : 'The camera could not be opened. You can choose an image instead.';
    } finally {
      documentStartButton.disabled = false;
    }
  }

  async function captureDocumentImage() {
    documentCaptureButton.disabled = true;
    try {
      const blob = await captureCanvasFrame(documentCamera, documentCanvas);
      const file = new File([blob], `verification-document-${documentIndex + 1}.jpg`, { type: 'image/jpeg' });
      await storeDocumentImage(file);
      stopDocumentCamera();
    } catch (error) {
      documentCaptureStatus.textContent = error.message || 'The image could not be captured. Please try again.';
    } finally {
      documentCaptureButton.disabled = false;
    }
  }

  function clearDocumentImage(index) {
    revokeUrl(documentUrls[index]);
    documentUrls[index] = '';
    documentImages[index] = null;
    if (index === documentIndex) {
      documentFileInput.value = '';
      renderDocumentCapture();
    }
  }

  function clearEvidence() {
    revokeUrl(selfieUrl);
    stopFaceCamera();
    selfieUrl = '';
    capturedSelfie = null;
    revokeUrl(faceRecordingUrl);
    faceRecordingUrl = '';
    faceRecordingFile = null;
    faceRecordingSession = null;
    documentUrls.forEach(revokeUrl);
    documentUrls = ['', ''];
    documentImages = [null, null];
    identityChallenge = null;
    faceCaptureInProgress = false;
    challengeIndex = 0;
    faceContinueButton.hidden = true;
    faceRetryButton.hidden = true;
    facePreview.removeAttribute('src');
    facePreview.hidden = true;
    renderChallengeProgress();
    renderReviewEvidence();
  }

  function updateSupportingTypes() {
    if (supportingOneType.value === supportingTwoType.value) {
      supportingTwoType.value = [...supportingTwoType.options]
        .map((option) => option.value)
        .find((value) => value && value !== supportingOneType.value);
    }
  }

  function onDocumentTypeChange() {
    supportingTypes.hidden = documentType.value !== 'none';
    if (previousDocumentType !== documentType.value && documentImages.some(Boolean)) {
      documentImages.forEach((_, index) => clearDocumentImage(index));
      documentCaptureStatus.textContent = 'Document choice changed. Capture new images for this document type.';
    }
    previousDocumentType = documentType.value;
    updateSupportingTypes();
  }

  function continueToDocumentSelection() {
    if (!capturedSelfie || !faceRecordingFile || !identityChallenge
      || challengeIndex !== FACE_CHALLENGES.length) {
      faceStatus.textContent = 'Complete the face check before continuing.';
      return;
    }
    setPanel('document');
  }

  function continueToDocumentCapture() {
    if (documentType.value === 'none' && supportingOneType.value === supportingTwoType.value) {
      documentCaptureStatus.textContent = 'Choose two different types of supporting documents.';
      return;
    }
    documentIndex = 0;
    setPanel('capture');
  }

  async function submitEvidence() {
    if (isLocked()) return;
    if (!capturedSelfie || !faceRecordingFile || !identityChallenge
      || challengeIndex !== FACE_CHALLENGES.length) {
      submitStatus.textContent = 'Complete the face verification before submitting.';
      return;
    }
    if (!documentImages[0] || !documentImages[1]) {
      submitStatus.textContent = 'Capture or choose both required document images before submitting.';
      return;
    }
    if (!attestation.checked || !consent.checked) {
      submitStatus.textContent = 'Confirm the document details and verification consent before submitting.';
      return;
    }
    const allImages = [capturedSelfie, ...documentImages];
    if (allImages.some((file) => file.size > 5 * 1024 * 1024)
      || faceRecordingFile.size > 8 * 1024 * 1024
      || allImages.reduce((total, file) => total + file.size, faceRecordingFile.size) > 12 * 1024 * 1024) {
      submitStatus.textContent = 'Each image must be 5 MB or less, the recording 8 MB or less, and the submission 12 MB or less.';
      return;
    }
    const supportingMode = documentType.value === 'none';
    const formData = new FormData();
    formData.append('selfie', capturedSelfie);
    formData.append('faceRecording', faceRecordingFile);
    formData.append('challengeId', identityChallenge.challengeId);
    formData.append('challengeToken', identityChallenge.token);
    formData.append('documentType', documentType.value);
    formData.append('consent', 'true');
    formData.append('nameAndDobAttested', 'true');
    if (supportingMode) {
      formData.append('supportingOneType', supportingOneType.value);
      formData.append('supportingTwoType', supportingTwoType.value);
      formData.append('supportingOne', documentImages[0]);
      formData.append('supportingTwo', documentImages[1]);
    } else {
      formData.append('front', documentImages[0]);
      formData.append('back', documentImages[1]);
    }
    submitButton.disabled = true;
    submitStatus.textContent = 'Encrypting and submitting your recording and images…';
    try {
      await request('/api/profiles/me/identity-verification', { method: 'POST', body: formData });
      state.identityStatus = 'pending';
      state.identityReason = '';
      consent.checked = false;
      attestation.checked = false;
      renderStatus();
      clearEvidence();
      submitStatus.textContent = 'Submitted. Your verification is being reviewed. You can refresh this status later.';
    } catch (error) {
      submitStatus.textContent = error.message || 'We could not submit your verification evidence.';
      submitButton.disabled = isLocked();
    }
  }

  form.querySelector('[data-verification-exit]').addEventListener('click', onBackToProfile);
  continueButton.addEventListener('click', onContinue);
  form.querySelector('[data-verification-continue]').addEventListener('click', () => setPanel('face'));
  form.querySelectorAll('[data-verification-back]').forEach((button) => {
    button.addEventListener('click', () => {
      const previous = { face: 'intro', document: 'face', capture: 'document', review: 'capture' }[activePanel];
      if (previous) setPanel(previous);
    });
  });
  faceRetryButton.addEventListener('click', resetFaceCheck);
  faceContinueButton.addEventListener('click', continueToDocumentSelection);
  documentType.addEventListener('change', onDocumentTypeChange);
  supportingOneType.addEventListener('change', updateSupportingTypes);
  supportingTwoType.addEventListener('change', updateSupportingTypes);
  form.querySelector('[data-document-continue]').addEventListener('click', continueToDocumentCapture);
  documentPreviousButton.addEventListener('click', () => {
    documentIndex = 0;
    renderDocumentCapture();
  });
  documentNextButton.addEventListener('click', () => {
    documentIndex = 1;
    renderDocumentCapture();
  });
  documentReviewButton.addEventListener('click', () => {
    if (!documentImages[0] || !documentImages[1]) {
      documentCaptureStatus.textContent = 'Capture both document images before reviewing.';
      return;
    }
    setPanel('review');
  });
  documentStartButton.addEventListener('click', startDocumentCamera);
  documentCaptureButton.addEventListener('click', captureDocumentImage);
  documentRetakeButton.addEventListener('click', () => {
    clearDocumentImage(documentIndex);
    documentCaptureStatus.textContent = 'Retake the image or choose another file.';
  });
  documentFileInput.addEventListener('change', async () => {
    const [file] = documentFileInput.files;
    documentFileInput.value = '';
    if (!file) return;
    try {
      await storeDocumentImage(file);
    } catch (error) {
      documentCaptureStatus.textContent = error.message || 'This document image could not be used.';
    }
  });
  submitButton.addEventListener('click', submitEvidence);
  refreshButton.addEventListener('click', refreshIdentityStatus);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (activePanel === 'face' && (faceStream || faceStartInProgress)) {
        stopFaceCamera();
        faceStatus.textContent = 'Camera paused.';
        faceRetryButton.hidden = false;
      }
      if (activePanel === 'capture' && (documentStream || documentStartButton.disabled)) {
        stopDocumentCamera();
        documentCaptureStatus.textContent = 'Camera paused while you left this screen. Open it again to continue.';
      }
    }
  });
  window.addEventListener('pagehide', () => {
    leave();
    revokeUrl(selfieUrl);
    revokeUrl(faceRecordingUrl);
    documentUrls.forEach(revokeUrl);
    if (faceLandmarker) faceLandmarker.close();
  });

  renderChallengeProgress();
  onDocumentTypeChange();
  renderStatus();

  return {
    enter,
    leave,
    refreshIdentityStatus,
  };
}
