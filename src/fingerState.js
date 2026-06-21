import { DETECTABLE } from "./fingeringData.js";

const FINGER_JOINTS = {
  L1: [5, 6, 8],
  L2: [9, 10, 12],
  L3: [13, 14, 16],
  R1: [5, 6, 8],
  R2: [9, 10, 12],
  R3: [13, 14, 16],
};

const MAX_HISTORY = 5;

function distance(a, b) {
  const dx = (a?.x || 0) - (b?.x || 0);
  const dy = (a?.y || 0) - (b?.y || 0);
  const dz = (a?.z || 0) - (b?.z || 0);
  return Math.hypot(dx, dy, dz);
}

function sub(a, b) {
  return {
    x: (a?.x || 0) - (b?.x || 0),
    y: (a?.y || 0) - (b?.y || 0),
    z: (a?.z || 0) - (b?.z || 0),
  };
}

function angleBetween(a, b) {
  const dot = a.x * b.x + a.y * b.y + a.z * b.z;
  const mag = Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z);
  if (!mag) return 0;
  const cosine = Math.max(-1, Math.min(1, dot / mag));
  return Math.acos(cosine) * (180 / Math.PI);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function handScale(lm) {
  return Math.max(0.001, distance(lm[5], lm[17]));
}

function findHand(hands, handedness) {
  return hands
    .filter((hand) => hand.handedness === handedness)
    .sort((a, b) => (b.score || 0) - (a.score || 0))[0];
}

function fingerFeature(lm, mcpIndex, pipIndex, tipIndex) {
  const scale = handScale(lm);
  const curl = angleBetween(sub(lm[pipIndex], lm[mcpIndex]), sub(lm[tipIndex], lm[pipIndex]));
  const extension = distance(lm[tipIndex], lm[mcpIndex]) / scale;
  const tipDrop = ((lm[tipIndex]?.y || 0) - (lm[mcpIndex]?.y || 0)) / scale;
  return curl - extension * 32 + tipDrop * 18;
}

function octaveFeature(lm) {
  const scale = handScale(lm);
  const curl = angleBetween(sub(lm[3], lm[2]), sub(lm[4], lm[3]));
  const spread = distance(lm[4], lm[5]) / scale;
  const vertical = ((lm[4]?.y || 0) - (lm[5]?.y || 0)) / scale;
  const depth = ((lm[4]?.z || 0) - (lm[5]?.z || 0)) / scale;
  return curl - spread * 38 + vertical * 22 - depth * 16;
}

export function extractFingerFeatures(hands) {
  const left = findHand(hands, "Left");
  const right = findHand(hands, "Right");
  const features = Object.fromEntries(DETECTABLE.map((id) => [id, null]));

  if (left?.landmarks?.length === 21) {
    features.OCT = octaveFeature(left.landmarks);
    features.L1 = fingerFeature(left.landmarks, ...FINGER_JOINTS.L1);
    features.L2 = fingerFeature(left.landmarks, ...FINGER_JOINTS.L2);
    features.L3 = fingerFeature(left.landmarks, ...FINGER_JOINTS.L3);
  }

  if (right?.landmarks?.length === 21) {
    features.R1 = fingerFeature(right.landmarks, ...FINGER_JOINTS.R1);
    features.R2 = fingerFeature(right.landmarks, ...FINGER_JOINTS.R2);
    features.R3 = fingerFeature(right.landmarks, ...FINGER_JOINTS.R3);
  }

  const visibleHands = [left, right].filter(Boolean);
  const averageScore =
    visibleHands.length > 0
      ? visibleHands.reduce((sum, hand) => sum + (hand.score || 0), 0) / visibleHands.length
      : 0;

  return {
    values: features,
    handsVisible: visibleHands.length,
    hasLeft: Boolean(left),
    hasRight: Boolean(right),
    confidence: averageScore,
  };
}

function classifyFeature(value, calibrationItem, previousState) {
  if (value == null || !calibrationItem) return null;
  const range = Math.max(0.001, calibrationItem.range || Math.abs(calibrationItem.downRef - calibrationItem.upRef));
  const margin = Math.max(0.02, range * 0.12);
  const pressEdge = calibrationItem.downIsHigher
    ? calibrationItem.threshold + (previousState === 1 ? -margin : margin)
    : calibrationItem.threshold - (previousState === 1 ? -margin : margin);

  return calibrationItem.downIsHigher ? (value >= pressEdge ? 1 : 0) : value <= pressEdge ? 1 : 0;
}

function majority(history) {
  const known = history.filter((item) => item === 0 || item === 1);
  if (!known.length) return null;
  const pressed = known.filter((item) => item === 1).length;
  return pressed >= Math.ceil(known.length / 2) ? 1 : 0;
}

export class FingerStateEstimator {
  constructor() {
    this.history = Object.fromEntries(DETECTABLE.map((id) => [id, []]));
    this.last = Object.fromEntries(DETECTABLE.map((id) => [id, null]));
  }

  reset() {
    this.history = Object.fromEntries(DETECTABLE.map((id) => [id, []]));
    this.last = Object.fromEntries(DETECTABLE.map((id) => [id, null]));
  }

  update(featureFrame, calibration, options = {}) {
    const states = {};
    const values = featureFrame?.values || {};
    const manualOctave = options.manualOctave ? 1 : 0;
    const useManualOctave = options.octaveMode === "manual" || !calibration?.items?.OCT;

    for (const id of DETECTABLE) {
      let raw = null;
      if (id === "OCT" && useManualOctave) {
        raw = manualOctave;
      } else if (featureFrame?.handsVisible >= 2 || id === "OCT") {
        raw = classifyFeature(values[id], calibration?.items?.[id], this.last[id]);
      }

      const bucket = this.history[id];
      bucket.push(raw);
      if (bucket.length > MAX_HISTORY) bucket.shift();
      const smoothed = majority(bucket);
      states[id] = smoothed;
      this.last[id] = smoothed;
    }

    const completeValues = DETECTABLE.filter((id) => states[id] === 0 || states[id] === 1).length;
    const visibilityWeight = clamp((featureFrame?.handsVisible || 0) / 2, 0, 1);
    const confidence = clamp(((featureFrame?.confidence || 0) * 0.7 + (completeValues / DETECTABLE.length) * 0.3) * visibilityWeight, 0, 1);

    return {
      ...states,
      octaveSource: useManualOctave ? "manual" : "auto",
      confidence,
      handsVisible: featureFrame?.handsVisible || 0,
      hasLeft: Boolean(featureFrame?.hasLeft),
      hasRight: Boolean(featureFrame?.hasRight),
      pending: completeValues < DETECTABLE.length || (featureFrame?.handsVisible || 0) < 2,
    };
  }
}
