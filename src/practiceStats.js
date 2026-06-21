import { FINGER_LABELS_KO } from "./fingeringData.js";

const STORAGE_KEY = "sax-fingering-coach-practice-stats-v1";
const ISSUE_COOLDOWN_MS = 1200;

function emptyStats() {
  return {
    passes: 0,
    corrections: 0,
    warnings: 0,
    fingers: {},
    notes: {},
    updatedAt: null,
  };
}

function loadStats() {
  try {
    return { ...emptyStats(), ...(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || {}) };
  } catch {
    return emptyStats();
  }
}

function saveStats(stats) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
}

function bump(target, key, field = "count") {
  if (!target[key]) target[key] = {};
  target[key][field] = (target[key][field] || 0) + 1;
}

function topEntry(entries, labeler = (key) => key) {
  const sorted = Object.entries(entries || {})
    .map(([key, value]) => ({ key, label: labeler(key), count: value.count || 0 }))
    .sort((a, b) => b.count - a.count);
  return sorted[0] || null;
}

export class PracticeStats {
  constructor() {
    this.stats = loadStats();
    this.lastIssueAt = new Map();
    this.passedNotes = new Set();
  }

  reset() {
    this.stats = emptyStats();
    this.lastIssueAt.clear();
    this.passedNotes.clear();
    saveStats(this.stats);
  }

  noteChanged(noteId) {
    this.passedNotes.delete(noteId);
  }

  recordPass(noteId) {
    if (this.passedNotes.has(noteId)) return false;
    this.passedNotes.add(noteId);
    this.stats.passes += 1;
    bump(this.stats.notes, noteId, "passes");
    this.stats.updatedAt = new Date().toISOString();
    saveStats(this.stats);
    return true;
  }

  recordIssues(noteId, issues, now = performance.now()) {
    let changed = false;
    for (const issue of issues || []) {
      if (!issue?.id) continue;
      const key = `${noteId}:${issue.id}:${issue.action}`;
      const last = this.lastIssueAt.get(key) || 0;
      if (now - last < ISSUE_COOLDOWN_MS) continue;
      this.lastIssueAt.set(key, now);
      if (issue.action === "warn") this.stats.warnings += 1;
      else this.stats.corrections += 1;
      bump(this.stats.fingers, issue.id);
      bump(this.stats.notes, noteId);
      changed = true;
    }
    if (changed) {
      this.stats.updatedAt = new Date().toISOString();
      saveStats(this.stats);
    }
    return changed;
  }

  summary() {
    return {
      passes: this.stats.passes || 0,
      corrections: this.stats.corrections || 0,
      warnings: this.stats.warnings || 0,
      topFinger: topEntry(this.stats.fingers, (id) => FINGER_LABELS_KO[id] || id),
      topNote: topEntry(this.stats.notes),
      updatedAt: this.stats.updatedAt,
    };
  }
}
