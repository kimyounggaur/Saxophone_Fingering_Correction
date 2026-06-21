import { CalibrationSession, clearCalibration, loadCalibration } from "./calibration.js";
import { compareFingering, CorrectHoldTimer } from "./compare.js";
import { getDetectableObject, getNote, MVP_NOTES } from "./fingeringData.js";
import { extractFingerFeatures, FingerStateEstimator } from "./fingerState.js";
import { createHandLandmarker, detectHands, drawHandLandmarks, startCamera } from "./handTracking.js";
import { PracticeStats } from "./practiceStats.js";
import { SaxCoachUI } from "./ui.js";

const ui = new SaxCoachUI();
const estimator = new FingerStateEstimator();
const holdTimer = new CorrectHoldTimer(1500);
const practiceStats = new PracticeStats();

let stream = null;
let landmarker = null;
let cameraState = "loading";
let trackerState = "loading";
let calibration = loadCalibration();
let calibrationSession = null;
let currentHands = [];
let currentFeatures = null;
let currentState = null;
let currentComparison = null;
let currentHold = { heldMs: 0, ratio: 0, passed: false };

ui.setNoteButtonHandler((noteId) => {
  ui.setNote(noteId);
  practiceStats.noteChanged(noteId);
  currentComparison = null;
  holdTimer.update(noteId, false);
  ui.setNextEnabled(false);
  renderStaticState();
});

ui.bind({
  onInstrumentChange: () => renderStaticState(),
  onNoteChange: () => {
    currentComparison = null;
    practiceStats.noteChanged(ui.noteId);
    holdTimer.update(ui.noteId, false);
    renderStaticState();
  },
  onNextNote: () => {
    const index = MVP_NOTES.indexOf(ui.noteId);
    const nextId = MVP_NOTES[(index + 1) % MVP_NOTES.length];
    ui.setNote(nextId);
    practiceStats.noteChanged(nextId);
    currentComparison = null;
    holdTimer.update(nextId, false);
    ui.setNextEnabled(false);
    renderStaticState();
  },
  onCalibrationStart: () => {
    calibrationSession = new CalibrationSession((nextCalibration) => {
      calibration = nextCalibration;
      estimator.reset();
    });
    calibrationSession.start();
    ui.updateCalibrationPanel(calibrationSession.status());
  },
  onCalibrationReset: () => {
    clearCalibration();
    calibration = null;
    calibrationSession?.stop();
    calibrationSession = null;
    estimator.reset();
    ui.updateCalibrationPanel({ active: false, progress: 0, error: "" });
    renderStaticState();
  },
  onCameraRetry: () => {
    initializeCamera();
  },
  onOctaveModeChange: (mode) => {
    ui.octaveMode = mode;
    estimator.reset();
  },
  onManualOctaveChange: () => {
    estimator.reset();
  },
  onReportReset: () => {
    practiceStats.reset();
    ui.renderPracticeReport(practiceStats.summary());
  },
});

function resizeCanvasToVideo() {
  const video = ui.video;
  const canvas = ui.canvas;
  if (!video || !canvas) return;
  const width = video.videoWidth || canvas.clientWidth || 1280;
  const height = video.videoHeight || canvas.clientHeight || 720;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

async function initializeCamera() {
  try {
    cameraState = "loading";
    ui.setCameraEmpty(true, "카메라 권한을 확인하고 있습니다.");
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    stream = await startCamera(ui.video);
    cameraState = "ready";
    ui.setCameraEmpty(false);
  } catch (error) {
    cameraState = "error";
    ui.setCameraEmpty(true, error?.message || "카메라를 열 수 없습니다.");
  }
}

async function initializeTracker() {
  try {
    trackerState = "loading";
    landmarker = await createHandLandmarker();
    trackerState = "ready";
  } catch (error) {
    trackerState = "error";
    console.error(error);
  }
}

function renderStaticState() {
  const note = getNote(ui.noteId);
  ui.renderNoteInfo(note, ui.instrument);
  const target = getDetectableObject(note);
  const comparison =
    currentComparison ||
    compareFingering(target, currentState, note, Boolean(calibration));
  ui.renderDiagram(note, comparison, currentState);
  ui.renderFingerChips(currentState);
  ui.updateStatuses({
    camera: cameraState,
    tracker: trackerState,
    calibration: Boolean(calibration),
    octaveSource: currentState?.octaveSource || (ui.octaveMode === "auto" && calibration?.items?.OCT ? "auto" : "manual"),
    handsVisible: currentState?.handsVisible || 0,
  });
  ui.renderPracticeReport(practiceStats.summary());
}

function updateCalibration(featureFrame) {
  if (!calibrationSession?.active) return;
  try {
    const status = calibrationSession.addSample(featureFrame);
    if (status?.calibration) calibration = status.calibration;
    ui.updateCalibrationPanel(status);
  } catch (error) {
    console.error(error);
    ui.updateCalibrationPanel({
      active: false,
      progress: 0,
      error: "캘리브레이션 저장 중 문제가 생겼습니다. 다시 시도해주세요.",
    });
  }
}

function updatePracticeState() {
  const note = getNote(ui.noteId);
  const target = getDetectableObject(note);
  currentComparison = compareFingering(target, currentState, note, Boolean(calibration));
  currentHold = holdTimer.update(note.id, currentComparison.readyToHold && (currentState?.confidence || 0) > 0.35);
  if (!currentComparison.pending) {
    practiceStats.recordIssues(note.id, [
      ...(currentComparison.details || []),
      ...(currentComparison.postureWarnings || []),
    ]);
  }
  if (currentHold.passed) practiceStats.recordPass(note.id);

  ui.renderNoteInfo(note, ui.instrument);
  ui.renderDiagram(note, currentComparison, currentState);
  ui.renderFingerChips(currentState);
  ui.renderPracticeReport(practiceStats.summary());
  ui.updateFeedback(
    currentComparison.message,
    currentHold,
    currentHold.passed,
    Boolean(ui.speechToggle?.checked),
  );
  ui.updateStatuses({
    camera: cameraState,
    tracker: trackerState,
    calibration: Boolean(calibration),
    octaveSource: currentState?.octaveSource || "manual",
    handsVisible: currentState?.handsVisible || 0,
  });
}

function frameLoop() {
  resizeCanvasToVideo();
  const canvas = ui.canvas;
  const ctx = canvas?.getContext("2d");

  if (landmarker && cameraState === "ready") {
    currentHands = detectHands(landmarker, ui.video);
  } else {
    currentHands = [];
  }

  currentFeatures = extractFingerFeatures(currentHands);
  updateCalibration(currentFeatures);
  currentState = estimator.update(currentFeatures, calibration, {
    octaveMode: ui.octaveMode,
    manualOctave: ui.manualOctave,
  });

  updatePracticeState();
  if (ctx && canvas) {
    drawHandLandmarks(ctx, currentHands, canvas.width, canvas.height, currentComparison);
  }
  requestAnimationFrame(frameLoop);
}

renderStaticState();
initializeCamera();
initializeTracker();
requestAnimationFrame(frameLoop);
