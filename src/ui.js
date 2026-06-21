import {
  CHART_CONFIGS,
  DETECTABLE,
  FINGER_LABELS_KO,
  getConcertPitch,
  getNote,
  MVP_NOTES,
} from "./fingeringData.js";
import { renderDiagram } from "./diagram.js";

const LOW_NOTES = ["D4", "E4", "F4", "F#4", "G4", "A4", "B4", "C5", "C#5"];
const HIGH_NOTES = ["D5", "E5", "F5", "F#5", "G5", "A5", "B5", "C6", "C#6"];

function setPill(el, text, kind = "") {
  if (!el) return;
  el.textContent = text;
  el.className = `status-pill ${kind}`.trim();
}

function stateText(value) {
  if (value === 1) return "누름";
  if (value === 0) return "뗌";
  return "보류";
}

export class SaxCoachUI {
  constructor() {
    this.video = document.getElementById("camera-video");
    this.canvas = document.getElementById("overlay-canvas");
    this.videoEmptyState = document.getElementById("video-empty-state");
    this.instrumentSelect = document.getElementById("instrument-select");
    this.calibrateButton = document.getElementById("calibrate-button");
    this.resetCalibrationButton = document.getElementById("reset-calibration-button");
    this.retryCameraButton = document.getElementById("retry-camera-button");
    this.cameraStatus = document.getElementById("camera-status");
    this.trackingStatus = document.getElementById("tracking-status");
    this.calibrationStatus = document.getElementById("calibration-status");
    this.octaveSource = document.getElementById("octave-source");
    this.handsReadout = document.getElementById("hands-readout");
    this.selectedNoteTitle = document.getElementById("selected-note-title");
    this.concertLabel = document.getElementById("concert-label");
    this.nextNoteButton = document.getElementById("next-note-button");
    this.diagramHost = document.getElementById("diagram-host");
    this.noteButtons = document.getElementById("note-buttons");
    this.lowBandButton = document.getElementById("low-band-button");
    this.highBandButton = document.getElementById("high-band-button");
    this.autoOctaveToggle = document.getElementById("auto-octave-toggle");
    this.manualOctaveButton = document.getElementById("manual-octave-button");
    this.speechToggle = document.getElementById("speech-toggle");
    this.feedbackText = document.getElementById("feedback-text");
    this.assistiveNote = document.getElementById("assistive-note");
    this.progressLabel = document.getElementById("progress-label");
    this.progressBar = document.getElementById("progress-bar");
    this.fingerChips = document.getElementById("finger-chips");
    this.calibrationPanel = document.getElementById("calibration-panel");
    this.calibrationStepText = document.getElementById("calibration-step-text");
    this.calibrationMeterFill = document.getElementById("calibration-meter-fill");
    this.reportSummary = document.getElementById("report-summary");
    this.reportMetrics = document.getElementById("report-metrics");
    this.resetReportButton = document.getElementById("reset-report-button");

    this.instrument = "alto";
    this.band = "low";
    this.noteId = "D4";
    this.manualOctave = false;
    this.octaveMode = "auto";
    this.lastSpoken = "";
    this.lastSpeakAt = 0;
    this.renderStaticControls();
  }

  bind(events) {
    this.instrumentSelect?.addEventListener("change", () => {
      this.instrument = this.instrumentSelect.value;
      events.onInstrumentChange?.(this.instrument);
    });

    this.calibrateButton?.addEventListener("click", () => events.onCalibrationStart?.());
    this.resetCalibrationButton?.addEventListener("click", () => events.onCalibrationReset?.());
    this.retryCameraButton?.addEventListener("click", () => events.onCameraRetry?.());
    this.nextNoteButton?.addEventListener("click", () => events.onNextNote?.());
    this.resetReportButton?.addEventListener("click", () => events.onReportReset?.());

    this.lowBandButton?.addEventListener("click", () => {
      this.setBand("low");
      events.onNoteChange?.(this.noteId);
    });
    this.highBandButton?.addEventListener("click", () => {
      this.setBand("high");
      events.onNoteChange?.(this.noteId);
    });

    this.autoOctaveToggle?.addEventListener("change", () => {
      this.octaveMode = this.autoOctaveToggle.checked ? "auto" : "manual";
      events.onOctaveModeChange?.(this.octaveMode, this.manualOctave);
    });

    this.manualOctaveButton?.addEventListener("click", () => {
      this.manualOctave = !this.manualOctave;
      this.renderManualOctave();
      events.onManualOctaveChange?.(this.manualOctave);
    });

    window.addEventListener("keydown", (event) => {
      if (event.code !== "Space") return;
      const tag = document.activeElement?.tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "BUTTON") return;
      event.preventDefault();
      this.manualOctave = !this.manualOctave;
      this.renderManualOctave();
      events.onManualOctaveChange?.(this.manualOctave);
    });
  }

  renderStaticControls() {
    this.renderFingerChips({});
    this.renderNoteButtons();
    this.renderManualOctave();
  }

  setBand(band) {
    this.band = band;
    const notes = band === "low" ? LOW_NOTES : HIGH_NOTES;
    if (!notes.includes(this.noteId)) this.noteId = notes[0];
    this.lowBandButton?.classList.toggle("active", band === "low");
    this.highBandButton?.classList.toggle("active", band === "high");
    this.renderNoteButtons();
  }

  setNote(noteId) {
    if (!MVP_NOTES.includes(noteId)) return;
    this.noteId = noteId;
    this.band = HIGH_NOTES.includes(noteId) ? "high" : "low";
    this.lowBandButton?.classList.toggle("active", this.band === "low");
    this.highBandButton?.classList.toggle("active", this.band === "high");
    this.renderNoteButtons();
  }

  setNextEnabled(enabled) {
    if (this.nextNoteButton) this.nextNoteButton.disabled = !enabled;
  }

  getCurrentNote() {
    return getNote(this.noteId);
  }

  renderNoteButtons() {
    if (!this.noteButtons) return;
    const notes = this.band === "low" ? LOW_NOTES : HIGH_NOTES;
    this.noteButtons.replaceChildren();
    for (const id of notes) {
      const note = getNote(id);
      const button = document.createElement("button");
      button.type = "button";
      button.className = `note-button ${id === this.noteId ? "active" : ""}`.trim();
      button.dataset.noteId = id;
      button.innerHTML = `${note.solfege}<span>${note.id}</span>`;
      button.addEventListener("click", () => {
        this.setNote(id);
        this.onNoteButton?.(id);
      });
      this.noteButtons.append(button);
    }
  }

  setNoteButtonHandler(handler) {
    this.onNoteButton = handler;
  }

  renderManualOctave() {
    if (!this.manualOctaveButton) return;
    this.manualOctaveButton.setAttribute("aria-pressed", String(this.manualOctave));
    this.manualOctaveButton.textContent = this.manualOctave ? "옥타브 ON" : "옥타브 OFF";
  }

  renderNoteInfo(note, instrument) {
    if (this.selectedNoteTitle) this.selectedNoteTitle.textContent = `${note.solfege} ${note.id}`;
    if (this.concertLabel) {
      const config = CHART_CONFIGS[instrument] || CHART_CONFIGS.alto;
      this.concertLabel.textContent = `${config.koreanName} 실음 ${getConcertPitch(note, instrument)}`;
    }
  }

  renderDiagram(note, comparison, currentState) {
    if (!this.diagramHost) return;
    this.diagramHost.innerHTML = renderDiagram(note, comparison, currentState);
  }

  renderFingerChips(currentState) {
    if (!this.fingerChips) return;
    this.fingerChips.replaceChildren();
    for (const id of DETECTABLE) {
      const chip = document.createElement("div");
      const value = currentState?.[id];
      chip.className = "finger-chip";
      chip.dataset.state = value === 0 || value === 1 ? String(value) : "pending";
      chip.dataset.quality = currentState?.qualities?.[id]?.warning ? "warn" : "ok";
      chip.textContent = `${FINGER_LABELS_KO[id]}: ${stateText(value)}`;
      this.fingerChips.append(chip);
    }
  }

  renderPracticeReport(summary) {
    if (!summary || !this.reportSummary || !this.reportMetrics) return;
    const hasData = summary.passes || summary.corrections || summary.warnings;
    this.reportSummary.textContent = hasData
      ? `가장 자주 흔들린 손가락은 ${summary.topFinger?.label || "없음"}입니다.`
      : "아직 누적된 연습 데이터가 없습니다.";

    const metrics = [
      ["정답", `${summary.passes}`],
      ["교정", `${summary.corrections}`],
      ["자세", `${summary.warnings}`],
      ["주의 음", summary.topNote ? `${summary.topNote.label}` : "-"],
    ];
    this.reportMetrics.replaceChildren(
      ...metrics.map(([label, value]) => {
        const item = document.createElement("div");
        item.className = "report-metric";
        item.innerHTML = `<span>${label}</span><strong>${value}</strong>`;
        return item;
      }),
    );
  }

  updateStatuses({ camera, tracker, calibration, octaveSource, handsVisible }) {
    if (camera === "ready") setPill(this.cameraStatus, "카메라 연결됨", "ok");
    else if (camera === "error") setPill(this.cameraStatus, "카메라 오류", "bad");
    else setPill(this.cameraStatus, "카메라 준비 중");

    if (tracker === "ready") setPill(this.trackingStatus, "손 인식 연결됨", "ok");
    else if (tracker === "error") setPill(this.trackingStatus, "손 인식 오류", "bad");
    else setPill(this.trackingStatus, "손 인식 준비 중");

    if (calibration) setPill(this.calibrationStatus, "캘리브레이션 완료", "ok");
    else setPill(this.calibrationStatus, "캘리브레이션 필요", "warn");

    const source = octaveSource === "auto" ? "자동" : "수동";
    setPill(this.octaveSource, `옥타브: ${source}`, octaveSource === "auto" ? "ok" : "");

    if (this.handsReadout) {
      const text = handsVisible === 2 ? "양손: 감지됨" : handsVisible === 1 ? "양손: 한 손만 감지" : "양손: 대기";
      this.handsReadout.textContent = text;
    }
  }

  setCameraEmpty(visible, text = "카메라 권한을 확인하고 있습니다.") {
    if (!this.videoEmptyState) return;
    this.videoEmptyState.classList.toggle("hidden", !visible);
    this.videoEmptyState.textContent = text;
  }

  updateFeedback(message, hold, passed, speak = false) {
    const text = passed ? "정답입니다. 다음 음으로 진행할 수 있습니다." : message;
    if (this.feedbackText) this.feedbackText.textContent = text;
    if (this.progressBar) this.progressBar.style.width = `${Math.round((hold?.ratio || 0) * 100)}%`;
    if (this.progressLabel) this.progressLabel.textContent = `유지 ${((hold?.heldMs || 0) / 1000).toFixed(1)}초`;
    this.setNextEnabled(Boolean(passed));

    if (speak) this.speak(text);
  }

  updateCalibrationPanel(status) {
    if (!this.calibrationPanel || !status) return;
    this.calibrationPanel.classList.toggle("hidden", !status.active && !status.error);
    const step = status.step;
    if (this.calibrationStepText) {
      if (status.error) {
        this.calibrationStepText.textContent = status.error;
      } else if (step) {
        this.calibrationStepText.textContent = `${status.index + 1}/${status.total}: ${step.label}`;
      } else {
        this.calibrationStepText.textContent = "완료";
      }
    }
    if (this.calibrationMeterFill) {
      this.calibrationMeterFill.style.width = `${Math.round((status.progress || 0) * 100)}%`;
    }
  }

  speak(text) {
    if (!this.speechToggle?.checked || !("speechSynthesis" in window)) return;
    const now = performance.now();
    if (text === this.lastSpoken && now - this.lastSpeakAt < 1800) return;
    this.lastSpoken = text;
    this.lastSpeakAt = now;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ko-KR";
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  }
}
