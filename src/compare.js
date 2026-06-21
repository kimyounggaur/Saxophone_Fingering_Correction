import { DETECTABLE, FINGER_LABELS_KO } from "./fingeringData.js";

const PRIORITY = ["OCT", "L1", "R1", "L2", "R2", "L3", "R3"];

export function diffFingers(target, current) {
  const targetObject = Array.isArray(target)
    ? Object.fromEntries(DETECTABLE.map((id, index) => [id, target[index]]))
    : target;

  return DETECTABLE.map((id) => {
    const expected = targetObject[id];
    const actual = current?.[id];
    let action = "pending";
    if (actual === 0 || actual === 1) {
      if (actual === expected) action = "ok";
      else action = expected === 1 ? "press" : "lift";
    }
    const quality = current?.qualities?.[id] || null;
    if (action === "ok" && quality?.warning) action = "warn";
    return { id, expected, actual, action, quality };
  });
}

export function correctionMessage(item) {
  if (!item || item.action === "ok") return "정확해요. 자세를 유지하세요.";
  if (item.action === "warn") {
    return item.id === "OCT"
      ? "옥타브 엄지 동작이 불안정해요. 엄지 끝이 더 또렷하게 보이게 해주세요."
      : item.quality?.angleWarning
        ? `${FINGER_LABELS_KO[item.id]} 위치는 맞지만 관절 각도가 불안정해요. 손가락 끝을 더 자연스럽게 세워주세요.`
        : `${FINGER_LABELS_KO[item.id]} 위치는 맞지만 추적이 흔들려요. 손가락 끝을 더 또렷하게 보여주세요.`;
  }
  if (item.action === "pending") return "양손을 모두 화면에 보여주세요.";
  if (item.id === "OCT") {
    return item.action === "press"
      ? "옥타브 키를 누르세요. 한 옥타브 위 음입니다."
      : "옥타브 키를 떼세요. 낮은 음입니다.";
  }
  return item.action === "press"
    ? `${FINGER_LABELS_KO[item.id]}를 누르세요.`
    : `${FINGER_LABELS_KO[item.id]}를 떼세요.`;
}

export function compareFingering(target, current, note, calibrationReady) {
  if (!calibrationReady) {
    return {
      diffs: diffFingers(target, current),
      allCorrect: false,
      readyToHold: false,
      pending: true,
      message: "캘리브레이션을 완료하면 실시간 교정이 시작됩니다.",
      details: [],
      postureWarnings: [],
    };
  }

  if (!current || current.handsVisible < 2) {
    return {
      diffs: diffFingers(target, current),
      allCorrect: false,
      readyToHold: false,
      pending: true,
      message: "양손을 모두 화면 안에 넣어주세요.",
      details: [],
      postureWarnings: [],
    };
  }

  const diffs = diffFingers(target, current);
  const hardErrors = diffs.filter((item) => item.action !== "ok" && item.action !== "warn");
  const postureWarnings = diffs.filter((item) => item.action === "warn");
  const actionable = [...hardErrors, ...postureWarnings];
  const pending = actionable.some((item) => item.action === "pending");

  if (pending) {
    return {
      diffs,
      allCorrect: false,
      readyToHold: false,
      pending: true,
      message: "손가락 상태를 판정하는 중입니다.",
      details: [],
      postureWarnings: [],
    };
  }

  if (!hardErrors.length && postureWarnings.length) {
    const orderedWarnings = [...postureWarnings].sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id));
    return {
      diffs,
      allCorrect: true,
      readyToHold: false,
      pending: false,
      message: orderedWarnings.slice(0, 1).map(correctionMessage).join(" "),
      details: orderedWarnings.slice(0, 2),
      postureWarnings,
    };
  }

  if (!actionable.length) {
    const ambiguity = note?.ambiguousWith?.length
      ? ` 이 손모양은 현재 모드에서 ${note.ambiguousWith.slice(0, 4).join(", ")}와 같게 보입니다.`
      : "";
    return {
      diffs,
      allCorrect: true,
      readyToHold: true,
      pending: false,
      message: `정확해요. 자세를 유지하세요.${ambiguity}`,
      details: [],
      postureWarnings: [],
    };
  }

  const ordered = [...hardErrors].sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id));
  const details = ordered.slice(0, 2);
  return {
    diffs,
    allCorrect: false,
    readyToHold: false,
    pending: false,
    message: details.map(correctionMessage).join(" "),
    details,
    postureWarnings,
  };
}

export class CorrectHoldTimer {
  constructor(requiredMs = 1500) {
    this.requiredMs = requiredMs;
    this.noteId = null;
    this.startedAt = null;
    this.passed = false;
  }

  update(noteId, allCorrect, now = performance.now()) {
    if (this.noteId !== noteId) {
      this.noteId = noteId;
      this.startedAt = null;
      this.passed = false;
    }

    if (!allCorrect) {
      this.startedAt = null;
      this.passed = false;
      return { heldMs: 0, ratio: 0, passed: false };
    }

    if (this.startedAt == null) this.startedAt = now;
    const heldMs = now - this.startedAt;
    const ratio = Math.min(1, heldMs / this.requiredMs);
    if (ratio >= 1) this.passed = true;
    return { heldMs, ratio, passed: this.passed };
  }
}
