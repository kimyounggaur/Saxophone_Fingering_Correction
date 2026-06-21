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
const OCCLUSION_HOLD_FRAMES = 2;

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

function fingerMetrics(lm, mcpIndex, pipIndex, tipIndex) {
  const scale = handScale(lm);
  const curl = angleBetween(sub(lm[pipIndex], lm[mcpIndex]), sub(lm[tipIndex], lm[pipIndex]));
  const extension = distance(lm[tipIndex], lm[mcpIndex]) / scale;
  const tipDrop = ((lm[tipIndex]?.y || 0) - (lm[mcpIndex]?.y || 0)) / scale;
  return {
    value: curl - extension * 32 + tipDrop * 18,
    curl,
    extension,
    tipDrop,
  };
}

function octaveMetrics(lm) {
  const scale = handScale(lm);
  const curl = angleBetween(sub(lm[3], lm[2]), sub(lm[4], lm[3]));
  const spread = distance(lm[4], lm[5]) / scale;
  const vertical = ((lm[4]?.y || 0) - (lm[5]?.y || 0)) / scale;
  const depth = ((lm[4]?.z || 0) - (lm[5]?.z || 0)) / scale;
  return {
    value: curl - spread * 38 + vertical * 22 - depth * 16,
    curl,
    extension: spread,
    tipDrop: vertical,
  };
}

export function extractFingerFeatures(hands) {
  const left = findHand(hands, "Left");
  const right = findHand(hands, "Right");
  const features = Object.fromEntries(DETECTABLE.map((id) => [id, null]));
  const metrics = Object.fromEntries(DETECTABLE.map((id) => [id, null]));

  if (left?.landmarks?.length === 21) {
    metrics.OCT = octaveMetrics(left.landmarks);
    metrics.L1 = fingerMetrics(left.landmarks, ...FINGER_JOINTS.L1);
    metrics.L2 = fingerMetrics(left.landmarks, ...FINGER_JOINTS.L2);
    metrics.L3 = fingerMetrics(left.landmarks, ...FINGER_JOINTS.L3);
  }

  if (right?.landmarks?.length === 21) {
    metrics.R1 = fingerMetrics(right.landmarks, ...FINGER_JOINTS.R1);
    metrics.R2 = fingerMetrics(right.landmarks, ...FINGER_JOINTS.R2);
    metrics.R3 = fingerMetrics(right.landmarks, ...FINGER_JOINTS.R3);
  }

  for (const id of DETECTABLE) features[id] = metrics[id]?.value ?? null;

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
    metrics,
  };
}

function classifyFeature(value, calibrationItem, previousState) {
  if (value == null || !calibrationItem) {
    return { state: null, certainty: 0, nearThreshold: true };
  }
  const range = Math.max(0.001, calibrationItem.range || Math.abs(calibrationItem.downRef - calibrationItem.upRef));
  const margin = Math.max(0.02, range * 0.12);
  const pressEdge = calibrationItem.downIsHigher
    ? calibrationItem.threshold + (previousState === 1 ? -margin : margin)
    : calibrationItem.threshold - (previousState === 1 ? -margin : margin);

  const state = calibrationItem.downIsHigher ? (value >= pressEdge ? 1 : 0) : value <= pressEdge ? 1 : 0;
  const distanceFromThreshold = Math.abs(value - calibrationItem.threshold) / range;
  return {
    state,
    certainty: clamp(distanceFromThreshold, 0, 1),
    nearThreshold: distanceFromThreshold < 0.22,
  };
}

function majority(history) {
  const known = history.filter((item) => item === 0 || item === 1);
  if (!known.length) return null;
  const pressed = known.filter((item) => item === 1).length;
  return pressed >= Math.ceil(known.length / 2) ? 1 : 0;
}

function postureAngleWarning(id, state, metrics) {
  if (state == null || !metrics || id === "OCT") return false;
  if (state === 1 && metrics.curl < 18) return true;
  if (state === 0 && metrics.curl > 118) return true;
  return false;
}

export class FingerStateEstimator {
  constructor() {
    this.history = Object.fromEntries(DETECTABLE.map((id) => [id, []]));
    this.last = Object.fromEntries(DETECTABLE.map((id) => [id, null]));
    this.missingFrames = Object.fromEntries(DETECTABLE.map((id) => [id, 0]));
  }

  reset() {
    this.history = Object.fromEntries(DETECTABLE.map((id) => [id, []]));
    this.last = Object.fromEntries(DETECTABLE.map((id) => [id, null]));
    this.missingFrames = Object.fromEntries(DETECTABLE.map((id) => [id, 0]));
  }

  update(featureFrame, calibration, options = {}) {
    const states = {};
    const values = featureFrame?.values || {};
    const qualities = {};
    const manualOctave = options.manualOctave ? 1 : 0;
    const useManualOctave = options.octaveMode === "manual" || !calibration?.items?.OCT;

    for (const id of DETECTABLE) {
      let raw = null;
      let certainty = 0;
      let nearThreshold = true;

      if (id === "OCT" && useManualOctave) {
        raw = manualOctave;
        certainty = 1;
        nearThreshold = false;
      } else if (featureFrame?.handsVisible >= 2 || id === "OCT") {
        const classified = classifyFeature(values[id], calibration?.items?.[id], this.last[id]);
        raw = classified.state;
        certainty = classified.certainty;
        nearThreshold = classified.nearThreshold;
      }

      if (raw == null && this.last[id] != null && this.missingFrames[id] < OCCLUSION_HOLD_FRAMES) {
        raw = this.last[id];
        certainty = 0.12;
        nearThreshold = true;
        this.missingFrames[id] += 1;
      } else if (raw == null) {
        this.missingFrames[id] += 1;
      } else {
        this.missingFrames[id] = 0;
      }

      const bucket = this.history[id];
      bucket.push(raw);
      if (bucket.length > MAX_HISTORY) bucket.shift();
      const smoothed = majority(bucket);
      const known = bucket.filter((item) => item === 0 || item === 1);
      const agreement = known.length
        ? known.filter((item) => item === smoothed).length / known.length
        : 0;
      const angleWarning = postureAngleWarning(id, smoothed, featureFrame?.metrics?.[id]);
      states[id] = smoothed;
      this.last[id] = smoothed;
      qualities[id] = {
        certainty,
        stability: agreement,
        warning: smoothed != null && (nearThreshold || certainty < 0.22 || agreement < 0.72 || angleWarning),
        angleWarning,
        occluded: this.missingFrames[id] > 0,
      };
    }

    const completeValues = DETECTABLE.filter((id) => states[id] === 0 || states[id] === 1).length;
    const visibilityWeight = clamp((featureFrame?.handsVisible || 0) / 2, 0, 1);
    const qualityAverage =
      DETECTABLE.reduce((sum, id) => sum + (qualities[id]?.certainty || 0), 0) / DETECTABLE.length;
    const confidence = clamp(
      ((featureFrame?.confidence || 0) * 0.55 +
        (completeValues / DETECTABLE.length) * 0.25 +
        qualityAverage * 0.2) *
        visibilityWeight,
      0,
      1,
    );

    return {
      ...states,
      octaveSource: useManualOctave ? "manual" : "auto",
      confidence,
      handsVisible: featureFrame?.handsVisible || 0,
      hasLeft: Boolean(featureFrame?.hasLeft),
      hasRight: Boolean(featureFrame?.hasRight),
      pending: completeValues < DETECTABLE.length || (featureFrame?.handsVisible || 0) < 2,
      qualities,
      metrics: featureFrame?.metrics || {},
    };
  }
}
