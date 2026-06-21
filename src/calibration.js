import { DETECTABLE } from "./fingeringData.js";

const STORAGE_KEY = "sax-fingering-coach-calibration-v1";
const STEP_DURATION_MS = 2000;

const STEPS = [
  {
    id: "down",
    label: "여섯 손가락 모두 누른 모양",
    keys: ["L1", "L2", "L3", "R1", "R2", "R3"],
  },
  {
    id: "up",
    label: "여섯 손가락 모두 뗀 모양",
    keys: ["L1", "L2", "L3", "R1", "R2", "R3"],
  },
  {
    id: "octDown",
    label: "왼손 엄지 옥타브 키 누른 모양",
    keys: ["OCT"],
  },
  {
    id: "octUp",
    label: "왼손 엄지 옥타브 키 뗀 모양",
    keys: ["OCT"],
  },
];

function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function computeItem(downRef, upRef) {
  const range = Math.abs(downRef - upRef);
  return {
    downRef,
    upRef,
    threshold: (downRef + upRef) / 2,
    downIsHigher: downRef > upRef,
    range,
  };
}

export function loadCalibration() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!parsed?.items) return null;
    const hasAll = DETECTABLE.every((id) => parsed.items[id]);
    return hasAll ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCalibration(calibration) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(calibration));
}

export function clearCalibration() {
  localStorage.removeItem(STORAGE_KEY);
}

export class CalibrationSession {
  constructor(onComplete) {
    this.onComplete = onComplete;
    this.index = -1;
    this.startedAt = 0;
    this.samples = Object.fromEntries(STEPS.map((step) => [step.id, []]));
    this.active = false;
    this.error = "";
  }

  start(now = performance.now()) {
    this.index = 0;
    this.startedAt = now;
    this.active = true;
    this.error = "";
  }

  stop() {
    this.active = false;
  }

  get step() {
    return STEPS[this.index] || null;
  }

  get progress() {
    if (!this.active) return 0;
    return Math.max(0, Math.min(1, (performance.now() - this.startedAt) / STEP_DURATION_MS));
  }

  addSample(featureFrame, now = performance.now()) {
    if (!this.active || !this.step) return null;
    const values = featureFrame?.values || {};
    const sample = {};
    let usable = true;

    for (const key of this.step.keys) {
      if (values[key] == null) usable = false;
      else sample[key] = values[key];
    }

    if (usable) this.samples[this.step.id].push(sample);

    if (now - this.startedAt < STEP_DURATION_MS) {
      return this.status();
    }

    const enoughSamples = this.samples[this.step.id].length >= 8;
    if (!enoughSamples) {
      this.error = "손이 충분히 보이지 않았습니다. 같은 단계로 다시 수집합니다.";
      this.samples[this.step.id] = [];
      this.startedAt = now;
      return this.status();
    }

    this.index += 1;
    this.startedAt = now;
    this.error = "";

    if (this.index >= STEPS.length) {
      this.active = false;
      const calibration = this.finish();
      this.onComplete?.(calibration);
      return this.status(calibration);
    }

    return this.status();
  }

  status(calibration = null) {
    return {
      active: this.active,
      step: this.step,
      index: this.index,
      total: STEPS.length,
      progress: this.progress,
      error: this.error,
      calibration,
    };
  }

  finish() {
    const items = {};
    for (const id of ["L1", "L2", "L3", "R1", "R2", "R3"]) {
      const downRef = average(this.samples.down.map((sample) => sample[id]).filter(Number.isFinite));
      const upRef = average(this.samples.up.map((sample) => sample[id]).filter(Number.isFinite));
      if (downRef == null || upRef == null) throw new Error(`${id} calibration failed`);
      items[id] = computeItem(downRef, upRef);
    }

    const octDownRef = average(this.samples.octDown.map((sample) => sample.OCT).filter(Number.isFinite));
    const octUpRef = average(this.samples.octUp.map((sample) => sample.OCT).filter(Number.isFinite));
    if (octDownRef == null || octUpRef == null) throw new Error("OCT calibration failed");
    items.OCT = computeItem(octDownRef, octUpRef);

    const calibration = {
      version: 1,
      createdAt: new Date().toISOString(),
      items,
    };
    saveCalibration(calibration);
    return calibration;
  }
}
