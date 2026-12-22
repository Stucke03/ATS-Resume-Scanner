/**
 * ATS Resume Scanner — Interactive UI Controller
 * Connects file parsing, 5-pillar ATS evaluation, interactive vendor breakdowns,
 * "What the ATS Sees" structured parser preview, synchronized inline-highlighted
 * Live Tailoring Editor, auto-saved local draft recovery, and ATS-safe DOCX/PDF exports.
 */

import { parseUploadedDocument } from './file-parser.js';
import { evaluateAtsMatch, buildTermRegex } from './ats-engine.js';
import { CLICHE_BUZZWORDS } from './taxonomy.js';
import { SAMPLE_PRESETS } from './presets.js';
import {
  renderFormattedResumeHtml,
  generateAtsSafeDocxBlob,
  parseTailoredResumeToDocument
} from './resume-exporter.js';

const HISTORY_STORAGE_KEY = 'ats_resume_scanner_history_v1';
const DRAFT_STORAGE_KEY = 'ats_resume_scanner_active_draft_v1';
const THEME_STORAGE_KEY = 'ats_resume_scanner_theme_v1';
const SAVED_RESUMES_KEY = 'ats_resume_scanner_saved_resumes_v1';
const SAVED_JDS_KEY = 'ats_resume_scanner_saved_jds_v1';
const MAX_SAVED_DOCS = 5;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 58; // r = 58 -> 364.4247

const PASSIVE_LINE_HIGHLIGHT_RX =
  /^(\s*(?:[-•*▪‣◦▸▹►–—]|\d+\.)\s+)((?:responsible for|duties included|helped(?:\s+(?:with|to))?|worked on|assisted(?:\s+(?:with|in))?|tasked with|participated in|involved in|was responsible|handled|tried to|exposure to|familiar with)\b)/gim;

const state = {
  resumeFileMeta: null,
  jdFileMeta: null,
  baselineResumeText: '',
  baselineScore: null,
  baselineMissingRequired: [],
  baselineSecondaryKeywords: [],
  currentReport: null,
  keywordFilter: 'all',
  keywordCategory: 'all',
  keywordSearch: '',
  activeView: 'report', // 'report' | 'ats-preview' | 'editor'
  selectedPlatformId: null,
  intakeCollapsed: false,
  editorHighlightsOn: true,
  chipClickMode: 'insert', // 'insert' | 'copy'
  lastEditorCursor: null,
  exportCompact: false
};

// DOM References
const els = {
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  themeToggleLabel: document.getElementById('themeToggleLabel'),

  presetSelect: document.getElementById('presetSelect'),
  loadPresetBtn: document.getElementById('loadPresetBtn'),
  statusBanner: document.getElementById('statusBanner'),

  draftRecoveryBanner: document.getElementById('draftRecoveryBanner'),
  draftRecoveryText: document.getElementById('draftRecoveryText'),
  discardRecoveredDraftBtn: document.getElementById('discardRecoveredDraftBtn'),
  dismissDraftBannerBtn: document.getElementById('dismissDraftBannerBtn'),

  intakeSection: document.getElementById('intakeSection'),
  intakeCollapsedBar: document.getElementById('intakeCollapsedBar'),
  collapsedResumeSummary: document.getElementById('collapsedResumeSummary'),
  collapsedJdSummary: document.getElementById('collapsedJdSummary'),
  expandIntakeBtn: document.getElementById('expandIntakeBtn'),
  intakeExpandedBody: document.getElementById('intakeExpandedBody'),
  intakeCollapseHeader: document.getElementById('intakeCollapseHeader'),
  collapseIntakeBtn: document.getElementById('collapseIntakeBtn'),

  resumeDropzone: document.getElementById('resumeDropzone'),
  resumeFileInput: document.getElementById('resumeFileInput'),
  resumeFilePill: document.getElementById('resumeFilePill'),
  resumeFilePillName: document.getElementById('resumeFilePillName'),
  clearResumeFileBtn: document.getElementById('clearResumeFileBtn'),
  resumeTextarea: document.getElementById('resumeTextarea'),
  resumeWordMeta: document.getElementById('resumeWordMeta'),

  jdDropzone: document.getElementById('jdDropzone'),
  jdFileInput: document.getElementById('jdFileInput'),
  jdFilePill: document.getElementById('jdFilePill'),
  jdFilePillName: document.getElementById('jdFilePillName'),
  clearJdFileBtn: document.getElementById('clearJdFileBtn'),
  jdTextarea: document.getElementById('jdTextarea'),
  jdWordMeta: document.getElementById('jdWordMeta'),

  savedResumesCount: document.getElementById('savedResumesCount'),
  saveCurrentResumeBtn: document.getElementById('saveCurrentResumeBtn'),
  savedResumesList: document.getElementById('savedResumesList'),
  savedJdsCount: document.getElementById('savedJdsCount'),
  saveCurrentJdBtn: document.getElementById('saveCurrentJdBtn'),
  savedJdsList: document.getElementById('savedJdsList'),

  resetAllBtn: document.getElementById('resetAllBtn'),
  analyzeBtn: document.getElementById('analyzeBtn'),

  resultsWorkspace: document.getElementById('resultsWorkspace'),
  tabAuditReport: document.getElementById('tabAuditReport'),
  tabAtsPreview: document.getElementById('tabAtsPreview'),
  tabLiveEditor: document.getElementById('tabLiveEditor'),
  tabLiveScoreBadge: document.getElementById('tabLiveScoreBadge'),

  auditReportView: document.getElementById('auditReportView'),
  atsPreviewView: document.getElementById('atsPreviewView'),
  liveEditorView: document.getElementById('liveEditorView'),
  jumpToLiveEditorBtn: document.getElementById('jumpToLiveEditorBtn'),
  jumpToAtsPreviewBtn: document.getElementById('jumpToAtsPreviewBtn'),

  saveSnapshotBtn: document.getElementById('saveSnapshotBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  printReportBtn: document.getElementById('printReportBtn'),
  openResumeExportModalBtn: document.getElementById('openResumeExportModalBtn'),

  scoreGaugeArc: document.getElementById('scoreGaugeArc'),
  overallScoreValue: document.getElementById('overallScoreValue'),
  verdictBadge: document.getElementById('verdictBadge'),
  verdictSummaryText: document.getElementById('verdictSummaryText'),
  baselineDeltaBadge: document.getElementById('baselineDeltaBadge'),
  detectedRoleHeading: document.getElementById('detectedRoleHeading'),
  scanDiagnosticMeta: document.getElementById('scanDiagnosticMeta'),
  pillarBreakdownList: document.getElementById('pillarBreakdownList'),
  platformCompatibilityStrip: document.getElementById('platformCompatibilityStrip'),
  platformBreakdownPanel: document.getElementById('platformBreakdownPanel'),

  recommendationsList: document.getElementById('recommendationsList'),
  keywordSummarySub: document.getElementById('keywordSummarySub'),
  keywordFilterGroup: document.getElementById('keywordFilterGroup'),
  keywordSearchInput: document.getElementById('keywordSearchInput'),
  keywordCategorySelect: document.getElementById('keywordCategorySelect'),
  keywordTableBody: document.getElementById('keywordTableBody'),
  softSkillsFooter: document.getElementById('softSkillsFooter'),
  parseabilityChecksList: document.getElementById('parseabilityChecksList'),
  qualificationsList: document.getElementById('qualificationsList'),
  impactStatsRow: document.getElementById('impactStatsRow'),
  bulletIssuesContainer: document.getElementById('bulletIssuesContainer'),

  // VIEW 2: What the ATS Sees
  atsIdentityCard: document.getElementById('atsIdentityCard'),
  atsSectionMappingGrid: document.getElementById('atsSectionMappingGrid'),
  atsTotalTenureBadge: document.getElementById('atsTotalTenureBadge'),
  atsChronologyAlerts: document.getElementById('atsChronologyAlerts'),
  atsWorkTimelineList: document.getElementById('atsWorkTimelineList'),
  atsEducationCertsContainer: document.getElementById('atsEducationCertsContainer'),
  atsSkillsInventoryContainer: document.getElementById('atsSkillsInventoryContainer'),
  atsRawStreamBox: document.getElementById('atsRawStreamBox'),

  // VIEW 3: Live Tailoring Editor
  toggleEditorHighlightsBtn: document.getElementById('toggleEditorHighlightsBtn'),
  editorHighlightLegend: document.getElementById('editorHighlightLegend'),
  editorHighlightBackdrop: document.getElementById('editorHighlightBackdrop'),
  liveResumeEditorTextarea: document.getElementById('liveResumeEditorTextarea'),
  liveEditorWordMeta: document.getElementById('liveEditorWordMeta'),
  revertResumeDraftBtn: document.getElementById('revertResumeDraftBtn'),
  copyTailoredResumeBtn: document.getElementById('copyTailoredResumeBtn'),
  editorPreviewPdfResumeBtn: document.getElementById('editorPreviewPdfResumeBtn'),
  editorDownloadDocxBtn: document.getElementById('editorDownloadDocxBtn'),
  liveScoreValue: document.getElementById('liveScoreValue'),
  liveDeltaValue: document.getElementById('liveDeltaValue'),
  chipActionModeBtn: document.getElementById('chipActionModeBtn'),
  liveMissingReqChips: document.getElementById('liveMissingReqChips'),
  liveSecondaryChips: document.getElementById('liveSecondaryChips'),
  liveHygieneSummary: document.getElementById('liveHygieneSummary'),
  liveJdReferenceBox: document.getElementById('liveJdReferenceBox'),

  // Resume Export & Preview Modal
  resumeExportModal: document.getElementById('resumeExportModal'),
  closeResumeExportModalBtn: document.getElementById('closeResumeExportModalBtn'),
  densityStandardBtn: document.getElementById('densityStandardBtn'),
  densityCompactBtn: document.getElementById('densityCompactBtn'),
  modalDownloadTxtBtn: document.getElementById('modalDownloadTxtBtn'),
  modalPrintPdfResumeBtn: document.getElementById('modalPrintPdfResumeBtn'),
  modalDownloadDocxBtn: document.getElementById('modalDownloadDocxBtn'),
  resumePreviewViewport: document.getElementById('resumePreviewViewport'),
  printableResumeMount: document.getElementById('printableResumeMount'),

  // History Drawer
  openHistoryBtn: document.getElementById('openHistoryBtn'),
  closeHistoryBtn: document.getElementById('closeHistoryBtn'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  historyDrawer: document.getElementById('historyDrawer'),
  historyListContainer: document.getElementById('historyListContainer'),
  historyCountBadge: document.getElementById('historyCountBadge'),

  toastNotice: document.getElementById('toastNotice')
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function countWords(text) {
  const trimmed = (text || '').trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

function scoreToneClass(score) {
  if (score >= 75) return 'tone-pass';
  if (score >= 52) return 'tone-warn';
  return 'tone-fail';
}

function scoreColorCss(score) {
  if (score >= 75) return 'var(--pass-bar)';
  if (score >= 52) return 'var(--warn-bar)';
  return 'var(--fail-bar)';
}

let toastTimer = null;
function showToast(message) {
  els.toastNotice.textContent = message;
  els.toastNotice.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toastNotice.hidden = true;
  }, 2600);
}

function setBanner(message, isError = false) {
  if (!message) {
    els.statusBanner.hidden = true;
    els.statusBanner.textContent = '';
    els.statusBanner.classList.remove('is-error');
    return;
  }
  els.statusBanner.textContent = message;
  els.statusBanner.classList.toggle('is-error', isError);
  els.statusBanner.hidden = false;
}

function updateWordCounters() {
  const resWords = countWords(els.resumeTextarea.value);
  const jdWords = countWords(els.jdTextarea.value);
  els.resumeWordMeta.textContent = `${resWords} word${resWords === 1 ? '' : 's'}`;
  els.jdWordMeta.textContent = `${jdWords} word${jdWords === 1 ? '' : 's'}`;
  els.liveEditorWordMeta.textContent = ` · ${resWords} word${resWords === 1 ? '' : 's'}`;
}

/* ==========================================================================
   Theme Management (Light / Dark)
   ========================================================================== */
function syncThemeUi() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  els.themeToggleLabel.textContent = current === 'dark' ? 'Light' : 'Dark';
  els.themeToggleBtn.setAttribute('aria-pressed', String(current === 'dark'));
}

function toggleColorTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore private-browsing storage errors
  }
  syncThemeUi();
}

/* ==========================================================================
   Collapsible Intake Bar Management
   ========================================================================== */
function updateCollapsedSummaryText() {
  const resWords = countWords(els.resumeTextarea.value);
  const jdWords = countWords(els.jdTextarea.value);
  const resName = state.resumeFileMeta ? state.resumeFileMeta.fileName : 'Plain Text Resume';
  const roleTitle = (state.currentReport && state.currentReport.targetTitle) || 'Job Description';

  els.collapsedResumeSummary.textContent = `${resName} (${resWords} words)`;
  els.collapsedJdSummary.textContent = `${roleTitle} (${jdWords} words)`;
}

function setIntakeCollapsed(collapsed) {
  state.intakeCollapsed = Boolean(collapsed);
  updateCollapsedSummaryText();

  els.intakeCollapsedBar.hidden = !state.intakeCollapsed;
  els.intakeExpandedBody.hidden = state.intakeCollapsed;
  els.expandIntakeBtn.setAttribute('aria-expanded', String(!state.intakeCollapsed));

  // Show "Collapse Inputs ↑" strip whenever expanded while a scan report already exists
  els.intakeCollapseHeader.hidden = state.intakeCollapsed || !state.currentReport;
}

/* ==========================================================================
   Automatic Local Session Draft Persistence
   ========================================================================== */
let draftSaveTimer = null;
function scheduleDraftSave() {
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    try {
      const resumeText = els.resumeTextarea.value;
      const jdText = els.jdTextarea.value;
      if (!resumeText.trim() && !jdText.trim()) {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
        return;
      }
      const payload = {
        resumeText,
        jdText,
        baselineResumeText: state.baselineResumeText || resumeText.trim(),
        baselineScore: state.baselineScore,
        hadScan: Boolean(state.currentReport),
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota exceeded
    }
  }, 360);
}

function clearSavedDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function tryRestoreSavedDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || (!saved.resumeText && !saved.jdText)) return;

    els.resumeTextarea.value = saved.resumeText || '';
    els.jdTextarea.value = saved.jdText || '';
    updateWordCounters();

    if (saved.hadScan && (saved.resumeText || '').trim().length >= 30 && (saved.jdText || '').trim().length >= 40) {
      const baselineRes = (saved.baselineResumeText || saved.resumeText).trim();
      const baseReport = evaluateAtsMatch(baselineRes, saved.jdText.trim(), null);

      state.baselineResumeText = baselineRes;
      state.baselineScore = typeof saved.baselineScore === 'number' ? saved.baselineScore : baseReport.overallScore;
      state.baselineMissingRequired = baseReport.keywords.missingRequired.map((k) => k.canonical);
      state.baselineSecondaryKeywords = [
        ...baseReport.keywords.synonymOnly.map((k) => ({
          canonical: k.canonical,
          targetPhrase: k.jdFormsUsed[0] || k.canonical
        })),
        ...baseReport.keywords.missingPreferred.map((k) => ({
          canonical: k.canonical,
          targetPhrase: k.jdFormsUsed[0] || k.canonical
        }))
      ];

      const liveText = saved.resumeText.trim();
      const activeReport =
        liveText === baselineRes ? baseReport : evaluateAtsMatch(liveText, saved.jdText.trim(), null);

      state.currentReport = activeReport;
      els.liveResumeEditorTextarea.value = saved.resumeText;
      els.resultsWorkspace.hidden = false;

      syncCategoryDropdown(activeReport);
      renderAuditReport(activeReport);
      renderAtsPreview(activeReport);
      renderLiveInspector(activeReport);
      setIntakeCollapsed(true);
    }

    els.draftRecoveryBanner.hidden = false;
  } catch {
    // Ignore malformed saved draft
  }
}

/* ==========================================================================
   Non-Overlapping Multi-Span Inline Highlighter (Editor Backdrop & JD Peek)
   ========================================================================== */
function applyHighlightIntervals(rawText, intervals, appendTrailingNewlineSpace = false) {
  if (!rawText) return '';

  // Sort longest & highest-priority spans first to pick a clean non-overlapping set
  const sortedCandidates = [...intervals].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted = [];
  for (const cand of sortedCandidates) {
    if (cand.end <= cand.start) continue;
    // Check overlap against accepted intervals
    let overlaps = false;
    for (const acc of accepted) {
      if (cand.start < acc.end && cand.end > acc.start) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  accepted.sort((a, b) => a.start - b.start);

  let html = '';
  let cursor = 0;
  for (const iv of accepted) {
    if (iv.start > cursor) {
      html += escapeHtml(rawText.slice(cursor, iv.start));
    }
    html += `<mark class="${iv.cls}">${escapeHtml(rawText.slice(iv.start, iv.end))}</mark>`;
    cursor = iv.end;
  }
  if (cursor < rawText.length) {
    html += escapeHtml(rawText.slice(cursor));
  }

  // Ensure trailing newline occupies full line height in backdrop pre-wrap div
  if (appendTrailingNewlineSpace && rawText.endsWith('\n')) {
    html += ' ';
  }

  return html;
}

function renderEditorBackdropHighlights(resumeText, report) {
  if (!state.editorHighlightsOn || !report) {
    els.editorHighlightBackdrop.innerHTML = '';
    els.editorHighlightBackdrop.hidden = true;
    els.editorHighlightLegend.hidden = true;
    return;
  }

  els.editorHighlightBackdrop.hidden = false;
  els.editorHighlightLegend.hidden = false;

  const intervals = [];

  // 1. Passive bullet openers (priority 3)
  PASSIVE_LINE_HIGHLIGHT_RX.lastIndex = 0;
  let pm;
  while ((pm = PASSIVE_LINE_HIGHLIGHT_RX.exec(resumeText)) !== null) {
    const start = pm.index + pm[1].length;
    const end = start + pm[2].length;
    intervals.push({ start, end, cls: 'hl-issue', priority: 3 });
  }

  // 2. First-person pronouns & Cliché buzzwords (priority 3)
  const pronounRx = /\b(?:I|my|me|myself)\b/g;
  let prm;
  while ((prm = pronounRx.exec(resumeText)) !== null) {
    intervals.push({ start: prm.index, end: prm.index + prm[0].length, cls: 'hl-issue', priority: 3 });
  }

  for (const phrase of CLICHE_BUZZWORDS) {
    const rx = buildTermRegex(phrase);
    let cm;
    while ((cm = rx.exec(resumeText)) !== null) {
      intervals.push({ start: cm.index, end: cm.index + cm[0].length, cls: 'hl-issue', priority: 3 });
    }
  }

  // 3. Matched Hard & Soft Skills (exact = priority 2, synonym-only = priority 1)
  const exactTerms = new Map();
  const synonymTerms = new Map();

  for (const kw of report.keywords.hard) {
    if (!kw.matched) continue;
    const jdLower = new Set(kw.jdFormsUsed.map((f) => f.toLowerCase()));
    for (const alias of kw.resumeFormsUsed) {
      const key = alias.toLowerCase();
      if (kw.matchType === 'exact' || jdLower.has(key)) {
        exactTerms.set(key, alias);
      } else {
        synonymTerms.set(key, alias);
      }
    }
  }

  for (const sk of report.keywords.soft) {
    if (!sk.matched) continue;
    for (const alias of sk.resumeFormsUsed || []) {
      exactTerms.set(alias.toLowerCase(), alias);
    }
  }

  for (const [, term] of exactTerms) {
    const rx = buildTermRegex(term);
    let m;
    while ((m = rx.exec(resumeText)) !== null) {
      const leadTrim = m[0].length - m[0].replace(/^[\s([,/|-]+/, '').length;
      intervals.push({
        start: m.index + leadTrim,
        end: m.index + m[0].length,
        cls: 'hl-exact',
        priority: 2
      });
    }
  }

  for (const [key, term] of synonymTerms) {
    if (exactTerms.has(key)) continue;
    const rx = buildTermRegex(term);
    let m;
    while ((m = rx.exec(resumeText)) !== null) {
      const leadTrim = m[0].length - m[0].replace(/^[\s([,/|-]+/, '').length;
      intervals.push({
        start: m.index + leadTrim,
        end: m.index + m[0].length,
        cls: 'hl-synonym',
        priority: 1
      });
    }
  }

  els.editorHighlightBackdrop.innerHTML = applyHighlightIntervals(resumeText, intervals, true);
  syncEditorBackdropScroll();
}

function renderHighlightedJdReference(jdText, report) {
  if (!jdText) {
    els.liveJdReferenceBox.textContent = '';
    return;
  }
  if (!report) {
    els.liveJdReferenceBox.textContent = jdText;
    return;
  }

  const intervals = [];

  for (const kw of report.keywords.hard) {
    const cls =
      kw.matchType === 'exact'
        ? 'jd-hl-exact'
        : kw.matchType === 'synonym'
          ? 'jd-hl-synonym'
          : 'jd-hl-missing';
    const prio = !kw.matched ? 3 : kw.matchType === 'synonym' ? 2 : 1;

    for (const form of kw.jdFormsUsed) {
      const rx = buildTermRegex(form);
      let m;
      while ((m = rx.exec(jdText)) !== null) {
        const leadTrim = m[0].length - m[0].replace(/^[\s([,/|-]+/, '').length;
        intervals.push({
          start: m.index + leadTrim,
          end: m.index + m[0].length,
          cls,
          priority: prio
        });
      }
    }
  }

  for (const sk of report.keywords.soft) {
    const cls = sk.matched ? 'jd-hl-exact' : 'jd-hl-missing';
    for (const form of sk.jdFormsUsed || []) {
      const rx = buildTermRegex(form);
      let m;
      while ((m = rx.exec(jdText)) !== null) {
        const leadTrim = m[0].length - m[0].replace(/^[\s([,/|-]+/, '').length;
        intervals.push({
          start: m.index + leadTrim,
          end: m.index + m[0].length,
          cls,
          priority: 1
        });
      }
    }
  }

  els.liveJdReferenceBox.innerHTML = applyHighlightIntervals(jdText, intervals, false);
}

function syncEditorBackdropScroll() {
  const ta = els.liveResumeEditorTextarea;
  const bd = els.editorHighlightBackdrop;
  if (ta.clientWidth > 0) {
    bd.style.width = `${ta.clientWidth}px`;
    bd.style.height = `${ta.clientHeight}px`;
  }
  bd.scrollTop = ta.scrollTop;
  bd.scrollLeft = ta.scrollLeft;
}

/* ==========================================================================
   Saved Recent Resumes & Job Listings (Past 5 Each in localStorage)
   ========================================================================== */
function getSavedDocsConfig(type) {
  if (type === 'resume') {
    return {
      key: SAVED_RESUMES_KEY,
      countEl: els.savedResumesCount,
      listEl: els.savedResumesList,
      textareaEl: els.resumeTextarea,
      pillEl: els.resumeFilePill,
      pillNameEl: els.resumeFilePillName,
      noun: 'resume',
      emptyHint: 'Uploaded files & scanned resumes are saved here automatically (up to 5).'
    };
  }
  return {
    key: SAVED_JDS_KEY,
    countEl: els.savedJdsCount,
    listEl: els.savedJdsList,
    textareaEl: els.jdTextarea,
    pillEl: els.jdFilePill,
    pillNameEl: els.jdFilePillName,
    noun: 'job listing',
    emptyHint: 'Uploaded files & scanned postings are saved here automatically (up to 5).'
  };
}

function loadSavedDocs(type) {
  const { key } = getSavedDocsConfig(type);
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_SAVED_DOCS) : [];
  } catch {
    return [];
  }
}

function writeSavedDocs(type, entries) {
  const { key } = getSavedDocsConfig(type);
  const trimmed = entries.slice(0, MAX_SAVED_DOCS);
  try {
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Ignore private-browsing / quota errors
  }
  return trimmed;
}

function deriveSavedDocLabel(type, text, fileMeta, labelHint = '') {
  if (fileMeta && fileMeta.fileName) {
    return String(fileMeta.fileName).trim();
  }
  if (labelHint && labelHint.trim()) {
    return labelHint.trim().slice(0, 60);
  }
  const firstLine = (text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•*\-#]+/, '').trim())
    .find((line) => line.length >= 2);
  if (firstLine) {
    return firstLine.length > 44 ? `${firstLine.slice(0, 41).trimEnd()}…` : firstLine;
  }
  return type === 'resume' ? 'Saved Resume' : 'Saved Job Listing';
}

function saveDocToLibrary(type, rawText, fileMeta = null, options = {}) {
  const { label = '', notifyToast = false } = options;
  const text = (rawText || '').trim();
  if (!text) return;

  const { noun } = getSavedDocsConfig(type);
  const docLabel = deriveSavedDocLabel(type, text, fileMeta, label);
  const signature = `${(fileMeta && fileMeta.fileName) || ''}|${text.slice(0, 120)}|${text.length}`;

  const existing = loadSavedDocs(type).filter((item) => item.signature !== signature);
  const entry = {
    id: `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    signature,
    label: docLabel,
    wordCount: countWords(text),
    fileMeta: fileMeta ? { ...fileMeta } : null,
    text,
    savedAt: new Date().toISOString()
  };

  existing.unshift(entry);
  writeSavedDocs(type, existing);
  renderSavedDocsList(type);
  if (notifyToast) {
    showToast(`Saved ${noun}: "${docLabel}"`);
  }
}

function renderSavedDocsList(type) {
  const cfg = getSavedDocsConfig(type);
  const entries = loadSavedDocs(type);
  cfg.countEl.textContent = `(${entries.length}/${MAX_SAVED_DOCS})`;

  if (entries.length === 0) {
    cfg.listEl.innerHTML = `<span class="saved-docs-empty">${escapeHtml(cfg.emptyHint)}</span>`;
    return;
  }

  cfg.listEl.innerHTML = entries
    .map((item) => {
      const extTag =
        item.fileMeta && item.fileMeta.sourceType && item.fileMeta.sourceType !== 'paste'
          ? item.fileMeta.sourceType.toUpperCase()
          : `${item.wordCount || countWords(item.text)}w`;
      const dateTip = item.savedAt
        ? new Date(item.savedAt).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
          })
        : '';
      const titleText = `${item.label} (${item.wordCount || countWords(item.text)} words${dateTip ? ` · Saved ${dateTip}` : ''})`;
      return `
        <div class="saved-doc-chip">
          <button
            type="button"
            class="saved-doc-load"
            data-load-saved-id="${escapeHtml(item.id)}"
            title="${escapeHtml(titleText)}"
          >
            <span class="saved-doc-name">${escapeHtml(item.label)}</span>
            <span class="saved-doc-tag tabular">${escapeHtml(extTag)}</span>
          </button>
          <button
            type="button"
            class="saved-doc-remove"
            data-remove-saved-id="${escapeHtml(item.id)}"
            aria-label="Remove ${escapeHtml(item.label)} from saved ${escapeHtml(cfg.noun)}s"
            title="Remove"
          >
            ✕
          </button>
        </div>
      `;
    })
    .join('');
}

function loadSavedDocIntoPane(type, entry) {
  const cfg = getSavedDocsConfig(type);
  cfg.textareaEl.value = entry.text || '';

  if (type === 'resume') {
    state.resumeFileMeta = entry.fileMeta ? { ...entry.fileMeta } : null;
  } else {
    state.jdFileMeta = entry.fileMeta ? { ...entry.fileMeta } : null;
  }

  if (entry.fileMeta && entry.fileMeta.fileName) {
    const ext = (entry.fileMeta.sourceType || 'file').toUpperCase();
    const size = entry.fileMeta.fileSizeKB != null ? ` · ${entry.fileMeta.fileSizeKB} KB` : '';
    cfg.pillNameEl.textContent = `${entry.fileMeta.fileName} (${ext}${size})`;
    cfg.pillEl.hidden = false;
  } else {
    cfg.pillEl.hidden = true;
  }

  updateWordCounters();
  updateCollapsedSummaryText();
  scheduleDraftSave();
  setBanner('');
  showToast(`Loaded ${cfg.noun}: "${entry.label}"`);
}

function removeSavedDoc(type, id) {
  const cfg = getSavedDocsConfig(type);
  const next = loadSavedDocs(type).filter((item) => item.id !== id);
  writeSavedDocs(type, next);
  renderSavedDocsList(type);
  showToast(`Removed saved ${cfg.noun}`);
}

/* ==========================================================================
   File Upload & Drag-and-Drop Wiring
   ========================================================================== */
async function handleDocumentUpload(file, target) {
  if (!file) return;
  setBanner(`Parsing "${file.name}" locally...`, false);

  try {
    const parsed = await parseUploadedDocument(file);
    if (target === 'resume') {
      state.resumeFileMeta = parsed.meta;
      els.resumeTextarea.value = parsed.text;
      els.resumeFilePillName.textContent = `${parsed.meta.fileName} (${parsed.meta.sourceType.toUpperCase()} · ${parsed.meta.fileSizeKB} KB)`;
      els.resumeFilePill.hidden = false;
    } else {
      state.jdFileMeta = parsed.meta;
      els.jdTextarea.value = parsed.text;
      els.jdFilePillName.textContent = `${parsed.meta.fileName} (${parsed.meta.sourceType.toUpperCase()} · ${parsed.meta.fileSizeKB} KB)`;
      els.jdFilePill.hidden = false;
    }

    saveDocToLibrary(target, parsed.text, parsed.meta, { notifyToast: false });
    updateWordCounters();
    scheduleDraftSave();
    setBanner('');
    showToast(`Loaded & saved ${file.name}`);
  } catch (err) {
    setBanner(err.message || 'Unable to parse uploaded document.', true);
  }
}

function bindDropzone(dropzoneEl, fileInputEl, target) {
  fileInputEl.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleDocumentUpload(file, target);
    fileInputEl.value = '';
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    dropzoneEl.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzoneEl.classList.add('drag-active');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    dropzoneEl.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzoneEl.classList.remove('drag-active');
    });
  });

  dropzoneEl.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleDocumentUpload(file, target);
  });
}

/* ==========================================================================
   Rendering VIEW 1: Full ATS Audit Report & Interactive Vendor Breakdown
   ========================================================================== */
function renderPlatformStripAndBreakdown(report) {
  els.platformCompatibilityStrip.innerHTML = report.platforms
    .map((plat) => {
      const isSelected = state.selectedPlatformId === plat.id;
      return `
        <button
          type="button"
          class="platform-cell ${isSelected ? 'is-selected' : ''}"
          data-platform-id="${escapeHtml(plat.id)}"
          aria-expanded="${isSelected}"
        >
          <div class="platform-top">
            <span class="platform-name">${escapeHtml(plat.name)}</span>
            <span class="platform-val tabular" style="color: ${scoreColorCss(plat.score)}">${plat.score}%</span>
          </div>
          <span class="platform-note">${escapeHtml(plat.note)}</span>
          <span class="platform-cta">${isSelected ? 'Hide rule breakdown ▴' : 'Inspect scoring rules ▾'}</span>
        </button>
      `;
    })
    .join('');

  const selectedPlat = report.platforms.find((p) => p.id === state.selectedPlatformId);
  if (!selectedPlat) {
    els.platformBreakdownPanel.hidden = true;
    els.platformBreakdownPanel.innerHTML = '';
    return;
  }

  els.platformBreakdownPanel.hidden = false;
  els.platformBreakdownPanel.innerHTML = `
    <div class="plat-detail-head">
      <div>
        <h3 class="plat-detail-title">${escapeHtml(selectedPlat.name)} — ${selectedPlat.score}% Simulated Match</h3>
        <p class="plat-detail-sub">${escapeHtml(selectedPlat.summary)}</p>
      </div>
      <button type="button" class="btn btn-ghost btn-xs" id="closePlatformBreakdownBtn">Close ✕</button>
    </div>
    <div class="plat-factors-grid">
      ${selectedPlat.factors
        .map((f) => {
          const pillCls = f.status === 'pass' ? 'st-pass' : f.status === 'warn' ? 'st-warn' : 'st-fail';
          const icon = f.status === 'pass' ? '✓' : f.status === 'warn' ? '!' : '✕';
          return `
            <div class="plat-factor-card">
              <div class="plat-factor-top">
                <span class="plat-factor-label">${escapeHtml(f.label)}</span>
                <span class="status-pill ${pillCls}">${icon} ${escapeHtml(f.impact)}</span>
              </div>
              <p class="plat-factor-desc">${escapeHtml(f.detail)}</p>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function syncCategoryDropdown(report) {
  const counts = new Map();
  for (const kw of report.keywords.hard) {
    counts.set(kw.category, (counts.get(kw.category) || 0) + 1);
  }

  const sortedCats = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (state.keywordCategory !== 'all' && !counts.has(state.keywordCategory)) {
    state.keywordCategory = 'all';
  }

  els.keywordCategorySelect.innerHTML =
    `<option value="all">All Categories (${report.keywords.hard.length})</option>` +
    sortedCats
      .map(
        ([cat, count]) =>
          `<option value="${escapeHtml(cat)}" ${state.keywordCategory === cat ? 'selected' : ''}>${escapeHtml(cat)} (${count})</option>`
      )
      .join('');
}

function renderAuditReport(report) {
  const score = report.overallScore;
  const dashOffset = GAUGE_CIRCUMFERENCE * (1 - score / 100);
  els.scoreGaugeArc.style.strokeDasharray = `${GAUGE_CIRCUMFERENCE.toFixed(2)}`;
  els.scoreGaugeArc.style.strokeDashoffset = `${dashOffset.toFixed(2)}`;
  els.scoreGaugeArc.style.stroke = scoreColorCss(score);
  els.overallScoreValue.textContent = `${score}%`;
  els.tabLiveScoreBadge.textContent = `${score}%`;

  els.verdictBadge.className = `verdict-chip band-${report.verdictTier.band}`;
  els.verdictBadge.textContent = report.verdictTier.label;
  els.verdictSummaryText.textContent = report.verdictTier.summary;

  if (state.baselineScore !== null && score !== state.baselineScore) {
    const diff = score - state.baselineScore;
    const sign = diff > 0 ? '+' : '';
    els.baselineDeltaBadge.textContent = `${sign}${diff} pts from initial scan (${state.baselineScore}%)`;
    els.baselineDeltaBadge.hidden = false;
  } else {
    els.baselineDeltaBadge.hidden = true;
  }

  els.detectedRoleHeading.textContent = report.targetTitle;
  const sourceLabel =
    report.fileMeta.sourceType === 'paste'
      ? 'Plain Text Input'
      : `${report.fileMeta.fileName} (${report.fileMeta.sourceType.toUpperCase()})`;
  els.scanDiagnosticMeta.textContent = `${sourceLabel} · ${report.wordCount} words · Audited in ${report.computedInMs}ms`;

  // Interactive 5 Weighted Pillars (Click to Jump)
  const pillarOrder = ['hardSkills', 'parseability', 'impact', 'roleAlignment', 'softSkills'];
  els.pillarBreakdownList.innerHTML = pillarOrder
    .map((key) => {
      const p = report.pillars[key];
      let subDetail = '';
      if (key === 'hardSkills') subDetail = `${p.matchedCount}/${p.totalCount} matched`;
      else if (key === 'parseability') subDetail = `${p.passCount}/${p.totalCount} checks passed`;
      else if (key === 'impact') subDetail = `${p.quantifiedCount}/${p.totalBullets} bullets quantified`;
      else if (key === 'roleAlignment') subDetail = `${p.semanticPercent}% context fit`;
      else if (key === 'softSkills') subDetail = `${p.matchedCount}/${p.totalCount} matched`;

      return `
        <button
          type="button"
          class="pillar-row-btn"
          data-jump-target="${escapeHtml(p.targetSectionId)}"
          title="Jump to ${escapeHtml(p.label)} breakdown"
        >
          <div class="pillar-name">
            <span>${escapeHtml(p.label)}</span>
            <span class="pillar-weight tabular">${p.weight}% wt · ${escapeHtml(subDetail)}</span>
          </div>
          <div class="bar-track" role="progressbar" aria-valuenow="${p.score}" aria-valuemin="0" aria-valuemax="100">
            <div class="bar-fill ${scoreToneClass(p.score)}" style="width: ${p.score}%"></div>
          </div>
          <div class="pillar-score tabular">
            <span>${p.score}%</span>
            <span class="pillar-arrow" aria-hidden="true">→</span>
          </div>
        </button>
      `;
    })
    .join('');

  // Interactive Simulated ATS Vendor Strip + Optional Expanded Rule Drawer
  renderPlatformStripAndBreakdown(report);

  // Prioritized Recommendations
  if (report.recommendations.length === 0) {
    els.recommendationsList.innerHTML = `
      <li class="action-item">
        <span class="gain-tag prio-low">Ready</span>
        <div>
          <p class="action-title">Strong alignment across all five ATS pillars</p>
          <p class="action-desc">Your resume covers required technical skills, clean single-column formatting, and measurable bullet outcomes.</p>
        </div>
      </li>
    `;
  } else {
    els.recommendationsList.innerHTML = report.recommendations
      .map(
        (rec) => `
        <li class="action-item">
          <span class="gain-tag prio-${escapeHtml(rec.priority)} tabular">${escapeHtml(rec.gain)}</span>
          <div>
            <p class="action-title">${escapeHtml(rec.title)}</p>
            <p class="action-desc">${escapeHtml(rec.action)}</p>
          </div>
        </li>
      `
      )
      .join('');
  }

  // Keyword Matrix
  renderKeywordTable(report);

  // Soft Skills Footer
  if (report.keywords.soft.length === 0) {
    els.softSkillsFooter.innerHTML = `<span class="soft-label">Soft Skills:</span><span class="pane-meta">No explicit soft-skill competencies detected in job posting.</span>`;
  } else {
    els.softSkillsFooter.innerHTML =
      `<span class="soft-label">Soft Skills &amp; Competencies (${report.pillars.softSkills.matchedCount}/${report.keywords.soft.length}):</span>` +
      report.keywords.soft
        .map(
          (s) =>
            `<span class="status-pill ${s.matched ? 'st-pass' : 'st-neutral'}">${s.matched ? '✓' : '○'} ${escapeHtml(s.canonical)}</span>`
        )
        .join('');
  }

  // Parseability & Structure Checks
  els.parseabilityChecksList.innerHTML = report.parseability.checks
    .map((chk) => {
      const stClass = chk.status === 'pass' ? 'st-pass' : chk.status === 'warn' ? 'st-warn' : 'st-fail';
      const symbol = chk.status === 'pass' ? '✓' : chk.status === 'warn' ? '!' : '✕';
      return `
        <li class="check-row">
          <span class="check-marker ${stClass}" aria-hidden="true">${symbol}</span>
          <div>
            <p class="check-title">${escapeHtml(chk.label)}</p>
            <p class="check-detail">${escapeHtml(chk.detail)}</p>
          </div>
        </li>
      `;
    })
    .join('');

  // Qualifications & Role Gates
  const q = report.qualifications;
  const titleBadgeMap = {
    exact: '<span class="status-pill st-pass">✓ Exact Title Match</span>',
    core_match: '<span class="status-pill st-pass">✓ Core Role Match</span>',
    partial: '<span class="status-pill st-warn">! Partial Title Overlap</span>',
    missing: '<span class="status-pill st-fail">✕ Title Missing</span>',
    not_detected: '<span class="status-pill st-neutral">Not Specified</span>'
  };

  const yearsDisplay =
    q.requiredYears !== null
      ? `${q.estimatedResumeYears} yrs parsed vs. ${q.requiredYears}+ yrs required`
      : `${q.estimatedResumeYears} yrs parsed (no strict minimum in JD)`;
  const yearsPill =
    q.yearsStatus === 'meets' || q.yearsStatus === 'not_specified'
      ? 'st-pass'
      : q.yearsStatus === 'close'
        ? 'st-warn'
        : 'st-fail';

  const degreeDisplay = q.requiredDegree
    ? `${q.resumeDegree.label} (JD asks: ${q.requiredDegree.label})`
    : `${q.resumeDegree.label} (No strict degree gate)`;
  const degreePill =
    q.degreeStatus === 'meets' || q.degreeStatus === 'not_specified'
      ? 'st-pass'
      : q.degreeStatus === 'partial'
        ? 'st-warn'
        : 'st-fail';

  const certHtml =
    q.certMatches.length === 0
      ? '<span class="status-pill st-neutral">None explicitly required</span>'
      : q.certMatches
          .map(
            (c) =>
              `<span class="status-pill ${c.matched ? 'st-pass' : 'st-warn'}">${c.matched ? '✓' : '○'} ${escapeHtml(c.canonical)}</span>`
          )
          .join(' ');

  els.qualificationsList.innerHTML = `
    <div class="qual-row">
      <span class="qual-key">Target Role Title (${escapeHtml(q.targetTitle || 'General')})</span>
      <span class="qual-val">${titleBadgeMap[q.titleMatchStatus] || titleBadgeMap.not_detected}</span>
    </div>
    <div class="qual-row">
      <span class="qual-key">Experience Tenure Gate</span>
      <span class="qual-val"><span class="status-pill ${yearsPill}">${escapeHtml(yearsDisplay)}</span></span>
    </div>
    <div class="qual-row">
      <span class="qual-key">Education Requirement</span>
      <span class="qual-val"><span class="status-pill ${degreePill}">${escapeHtml(degreeDisplay)}</span></span>
    </div>
    <div class="qual-row">
      <span class="qual-key">Named Certifications</span>
      <span class="qual-val">${certHtml}</span>
    </div>
    <div class="qual-row">
      <span class="qual-key">Contextual Vocabulary Fit (TF-IDF Cosine)</span>
      <span class="qual-val tabular">${q.semanticPercent}% alignment</span>
    </div>
  `;

  // Measurable Impact & Bullet Audit
  const imp = report.impact;
  const hygieneIssuesCount =
    imp.pronounCount + imp.clichesFound.length + imp.stuffedKeywords.length;

  els.impactStatsRow.innerHTML = `
    <div class="impact-stat">
      <div class="impact-stat-val tabular">${imp.quantifiedRate}%</div>
      <div class="impact-stat-label">Quantified Bullets (${imp.quantifiedCount}/${imp.totalBullets})</div>
      <div class="impact-stat-bench">Target: ≥ 45% with metrics</div>
    </div>
    <div class="impact-stat">
      <div class="impact-stat-val tabular">${imp.strongVerbRate}%</div>
      <div class="impact-stat-label">Strong Action Verb Openers</div>
      <div class="impact-stat-bench">Target: ≥ 75% decisive verbs</div>
    </div>
    <div class="impact-stat">
      <div class="impact-stat-val tabular">${imp.weakOpenerBullets.length}</div>
      <div class="impact-stat-label">Passive / Weak Openers</div>
      <div class="impact-stat-bench">Target: 0 ("Responsible for...")</div>
    </div>
    <div class="impact-stat">
      <div class="impact-stat-val tabular">${hygieneIssuesCount}</div>
      <div class="impact-stat-label">Pronouns, Clichés &amp; Stuffing</div>
      <div class="impact-stat-bench">Target: 0 filler flags</div>
    </div>
  `;

  const bulletCards = [];
  for (const b of imp.weakOpenerBullets.slice(0, 4)) {
    bulletCards.push(`
      <div class="bullet-issue-item is-passive">
        <div class="bullet-issue-tag">Passive Opener${!b.hasMetric ? ' + Missing Metric' : ''} — Replace with Strong Action Verb</div>
        <p class="bullet-issue-text">"${escapeHtml(b.text)}"</p>
      </div>
    `);
  }

  const remainingUnquantified = imp.unquantifiedBullets
    .filter((b) => !b.hasWeakOpener)
    .slice(0, 4);
  for (const b of remainingUnquantified) {
    bulletCards.push(`
      <div class="bullet-issue-item">
        <div class="bullet-issue-tag">Unquantified Bullet — Add %, $, Scale, Volume, or Time Saved</div>
        <p class="bullet-issue-text">"${escapeHtml(b.text)}"</p>
      </div>
    `);
  }

  if (imp.clichesFound.length > 0 || imp.pronounCount > 0 || imp.stuffedKeywords.length > 0) {
    const notes = [];
    if (imp.pronounCount > 0) notes.push(`${imp.pronounCount} first-person pronoun(s) (I / my / me)`);
    if (imp.clichesFound.length > 0) notes.push(`cliché buzzwords (${imp.clichesFound.join(', ')})`);
    if (imp.stuffedKeywords.length > 0) notes.push(`over-repeated keywords (${imp.stuffedKeywords.join(', ')})`);
    bulletCards.push(`
      <div class="bullet-issue-item">
        <div class="bullet-issue-tag">Tone &amp; Keyword Density Alert</div>
        <p class="bullet-issue-text">Detected ${escapeHtml(notes.join(' · '))}. Removing subjective filler keeps recruiter scanning crisp.</p>
      </div>
    `);
  }

  if (bulletCards.length === 0) {
    els.bulletIssuesContainer.innerHTML = `
      <div style="font-size: 0.85rem; color: var(--pass-ink); font-weight: 600;">
        ✓ Clean bullet mechanics: strong action verb openers, healthy quantification rate, and zero cliché or pronoun flags.
      </div>
    `;
  } else {
    els.bulletIssuesContainer.innerHTML = bulletCards.join('');
  }
}

function renderKeywordTable(report) {
  const allHard = report.keywords.hard;
  const matchedTotal = allHard.filter((k) => k.matched).length;
  const missingReqTotal = report.keywords.missingRequired.length;
  const synTotal = report.keywords.synonymOnly.length;

  els.keywordSummarySub.textContent = `${matchedTotal} of ${allHard.length} technical & domain keywords matched (${missingReqTotal} required missing${synTotal ? `, ${synTotal} synonym-only` : ''}).`;

  document.getElementById('kwFilterAll').textContent = `All (${allHard.length})`;
  document.getElementById('kwFilterMissingReq').textContent = `Missing Required (${missingReqTotal})`;
  document.getElementById('kwFilterSynonym').textContent = `Synonym Only (${synTotal})`;
  document.getElementById('kwFilterMatched').textContent = `Matched (${matchedTotal})`;

  const searchLower = state.keywordSearch.trim().toLowerCase();

  const filtered = allHard.filter((kw) => {
    if (state.keywordFilter === 'missing-req' && !(!kw.matched && kw.priority === 'required')) return false;
    if (state.keywordFilter === 'synonym' && kw.matchType !== 'synonym') return false;
    if (state.keywordFilter === 'matched' && !kw.matched) return false;

    if (state.keywordCategory !== 'all' && kw.category !== state.keywordCategory) return false;

    if (searchLower) {
      const hay = `${kw.canonical} ${kw.category} ${kw.jdFormsUsed.join(' ')} ${kw.resumeFormsUsed.join(' ')} ${kw.snippet}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }

    return true;
  });

  if (filtered.length === 0) {
    els.keywordTableBody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; padding: 1.5rem; color: var(--ink-muted);">
          No keywords match your active filter or search query.
        </td>
      </tr>
    `;
    return;
  }

  els.keywordTableBody.innerHTML = filtered
    .map((kw) => {
      let statusBadge = '';
      if (kw.matchType === 'exact') {
        statusBadge = `<span class="status-pill st-pass">✓ Exact Match</span>`;
      } else if (kw.matchType === 'synonym') {
        statusBadge = `<span class="status-pill st-warn" title="Resume uses ${escapeHtml(kw.resumeFormsUsed.join(', '))}; JD uses ${escapeHtml(kw.jdFormsUsed.join(', '))}">≈ Synonym (${escapeHtml(kw.resumeFormsUsed[0])} → ${escapeHtml(kw.jdFormsUsed[0])})</span>`;
      } else {
        statusBadge = `<span class="status-pill st-fail">✕ Missing</span>`;
      }

      const prioBadge =
        kw.priority === 'required'
          ? `<span class="status-pill st-neutral" style="font-weight:700;">Required</span>`
          : `<span class="status-pill st-neutral" style="opacity:0.8;">Preferred</span>`;

      const placementText = !kw.matched
        ? '—'
        : kw.inExperienceContext
          ? 'Experience & Skills'
          : 'Skills List Only';

      const copyTarget = kw.jdFormsUsed[0] || kw.canonical;

      return `
        <tr>
          <td>
            <div class="kw-name-cell">
              <span class="kw-term">${escapeHtml(kw.canonical)}</span>
              <button type="button" class="kw-copy-btn" data-copy-kw="${escapeHtml(copyTarget)}" title="Copy keyword">
                Copy
              </button>
            </div>
          </td>
          <td><span class="kw-cat-tag">${escapeHtml(kw.category)}</span></td>
          <td>${prioBadge}</td>
          <td>${statusBadge}</td>
          <td class="tabular" style="font-family: var(--font-mono); font-size: 0.78rem; white-space: nowrap;">
            ${kw.jdCount}× JD · ${kw.resumeCount}× Res
          </td>
          <td style="font-size: 0.79rem; color: var(--ink-secondary); white-space: nowrap;">${escapeHtml(placementText)}</td>
          <td><div class="kw-snippet">${escapeHtml(kw.snippet || 'Mentioned in job posting')}</div></td>
        </tr>
      `;
    })
    .join('');
}

/* ==========================================================================
   Rendering VIEW 2: "What the ATS Sees" Structured Parser Preview
   ========================================================================== */
function renderAtsPreview(report) {
  const prof = report.parsedProfile;
  const id = prof.identity;

  const fieldVal = (val, fallback = 'Not Extracted') =>
    val
      ? `<span class="identity-v">${escapeHtml(val)}</span>`
      : `<span class="identity-v is-missing">✕ ${escapeHtml(fallback)}</span>`;

  const linksHtml =
    id.links.length > 0
      ? `<div class="chip-cloud">${id.links.map((l) => `<span class="status-pill st-neutral">${escapeHtml(l)}</span>`).join('')}</div>`
      : `<span class="identity-v is-missing">✕ No LinkedIn / GitHub / Portfolio URL found</span>`;

  const hazardsHtml =
    id.layoutHazards.length > 0
      ? `<div class="hazard-alert-box"><strong>Binary Layout Hazards Detected:</strong> ${escapeHtml(id.layoutHazards.join(' · '))}</div>`
      : '';

  els.atsIdentityCard.innerHTML = `
    <div class="identity-kv-grid">
      <span class="identity-k">Candidate</span>
      ${fieldVal(id.fullName)}
      <span class="identity-k">Headline</span>
      ${id.headline ? `<span class="identity-v">${escapeHtml(id.headline)}</span>` : `<span class="pane-meta">None below name (optional)</span>`}
      <span class="identity-k">Email</span>
      ${fieldVal(id.email, 'Missing Email')}
      <span class="identity-k">Phone</span>
      ${fieldVal(id.phone, 'Missing Phone')}
      <span class="identity-k">Location</span>
      ${fieldVal(id.location, 'No City/State or Remote tag')}
      <span class="identity-k">Profiles</span>
      <div>${linksHtml}</div>
      <span class="identity-k">Ingestion</span>
      <span class="pane-meta tabular">${escapeHtml(id.fileName)} (${escapeHtml(id.sourceType.toUpperCase())} · ~${id.pageCount} page${id.pageCount > 1 ? 's' : ''})</span>
    </div>
    ${hazardsHtml}
  `;

  // Section Bucket Mapping Grid
  const bucketsHtml = prof.sectionBuckets
    .map(
      (b) => `
        <div class="bucket-card">
          <div>
            <span class="bucket-name">${escapeHtml(b.label)}</span>
            <span class="bucket-heading-sub">${escapeHtml(b.heading)}</span>
          </div>
          <span class="status-pill ${b.mapped ? 'st-pass' : 'st-neutral'} tabular">
            ${b.mapped ? `${b.lineCount} lines` : 'Empty'}
          </span>
        </div>
      `
    )
    .join('');

  const unmappedHtml =
    prof.unmappedHeadings.length > 0
      ? `<div class="unmapped-warning-box">
          <strong>Unrecognized Section Heading(s):</strong> "${escapeHtml(prof.unmappedHeadings.join('", "'))}" (${prof.unmappedLines.length} lines routed to generic Other bucket). Rename to standard ATS headers like EXPERIENCE, PROJECTS, or SKILLS.
        </div>`
      : '';

  els.atsSectionMappingGrid.innerHTML = `<div class="bucket-grid">${bucketsHtml}</div>${unmappedHtml}`;

  // Work History Timeline & Chronology Alerts
  els.atsTotalTenureBadge.textContent = `${prof.workHistory.length} role${prof.workHistory.length === 1 ? '' : 's'} · ~${report.qualifications.estimatedResumeYears} yrs merged tenure`;

  els.atsChronologyAlerts.innerHTML = prof.chronologyAlerts
    .map(
      (al) => `
        <div class="chrono-alert-item sev-${escapeHtml(al.severity)}">
          ${al.severity === 'fail' ? '✕' : al.severity === 'warn' ? '!' : 'ℹ'} ${escapeHtml(al.text)}
        </div>
      `
    )
    .join('');

  if (prof.workHistory.length === 0) {
    els.atsWorkTimelineList.innerHTML = `
      <p class="pane-meta" style="margin: 0;">
        No structured work roles were isolated under an Experience heading. Ensure your resume uses a standard "EXPERIENCE" or "WORK EXPERIENCE" heading with "Role | Company | Month Year – Month Year" lines.
      </p>
    `;
  } else {
    els.atsWorkTimelineList.innerHTML = prof.workHistory
      .map((role) => {
        const skillsTags =
          role.skillsDemonstrated.length > 0
            ? role.skillsDemonstrated
                .map((s) => `<span class="status-pill st-pass">✓ ${escapeHtml(s)}</span>`)
                .join('')
            : `<span class="status-pill st-neutral">0 target JD skills in this role's bullets</span>`;

        return `
          <div class="timeline-role-card">
            <div class="timeline-role-head">
              <div>
                <div class="timeline-role-title">${escapeHtml(role.title)}</div>
                <div class="timeline-role-org">${escapeHtml(role.company)}${role.location ? ` · ${escapeHtml(role.location)}` : ''}</div>
              </div>
              <div class="timeline-role-dates tabular">
                <div><strong>${escapeHtml(role.dateLabel)}</strong></div>
                <div>${escapeHtml(role.durationLabel)}</div>
              </div>
            </div>
            <div class="timeline-role-meta">
              <span class="status-pill st-neutral tabular">${role.bulletCount} bullet${role.bulletCount === 1 ? '' : 's'} (${role.quantifiedBullets} quantified)</span>
              ${skillsTags}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Education, Certifications & Projects
  const requiredCertSet = new Set(report.qualifications.certMatches.map((c) => c.canonical));

  const eduHtml =
    prof.educationEntries.length > 0
      ? prof.educationEntries.map((e) => `<div style="font-size: 0.84rem; margin-bottom: 0.35rem;"><strong>•</strong> ${escapeHtml(e)}</div>`).join('')
      : `<span class="pane-meta">No degree entry isolated under Education.</span>`;

  const certsHtml =
    prof.certificationsFound.length > 0
      ? `<div class="chip-cloud">${prof.certificationsFound
          .map(
            (c) =>
              `<span class="status-pill ${requiredCertSet.has(c) ? 'st-pass' : 'st-neutral'}">${requiredCertSet.has(c) ? '✓ JD Match: ' : ''}${escapeHtml(c)}</span>`
          )
          .join('')}</div>`
      : `<span class="pane-meta">No named industry certifications detected on resume.</span>`;

  const projHtml =
    prof.projectEntries.length > 0
      ? prof.projectEntries
          .map(
            (p) =>
              `<div style="font-size: 0.83rem; margin-bottom: 0.35rem;"><strong>${escapeHtml(p.name)}</strong> <span class="pane-meta tabular">(${p.bullets.length} bullet${p.bullets.length === 1 ? '' : 's'})</span></div>`
          )
          .join('')
      : `<span class="pane-meta">No dedicated Projects section detected.</span>`;

  els.atsEducationCertsContainer.innerHTML = `
    <div class="edu-group-block">
      <h3 class="edu-group-title">Academic Degrees</h3>
      ${eduHtml}
    </div>
    <div class="edu-group-block">
      <h3 class="edu-group-title">Recognized Certifications</h3>
      ${certsHtml}
    </div>
    <div class="edu-group-block">
      <h3 class="edu-group-title">Parsed Projects</h3>
      ${projHtml}
    </div>
  `;

  // Indexed Technical Skills Inventory
  const invEntries = Object.entries(prof.skillsInventory);
  if (invEntries.length === 0) {
    els.atsSkillsInventoryContainer.innerHTML = `<span class="pane-meta">No taxonomy skills detected yet.</span>`;
  } else {
    const jdHardMap = new Map(report.keywords.hard.map((k) => [k.canonical, k]));
    els.atsSkillsInventoryContainer.innerHTML = invEntries
      .map(
        ([cat, skills]) => `
          <div class="inv-cat-row">
            <div class="inv-cat-name">${escapeHtml(cat)} (${skills.length})</div>
            <div class="chip-cloud">
              ${skills
                .map((s) => {
                  const inJd = jdHardMap.has(s);
                  return `<span class="status-pill ${inJd ? 'st-pass' : 'st-neutral'}">${inJd ? '✓ ' : ''}${escapeHtml(s)}</span>`;
                })
                .join('')}
            </div>
          </div>
        `
      )
      .join('');
  }

  // Raw Linear Text Stream
  els.atsRawStreamBox.innerHTML = prof.rawLines
    .map(
      (line, idx) => `
        <div class="raw-line">
          <span class="raw-ln">${String(idx + 1).padStart(2, '0')}</span>
          <span>${line ? escapeHtml(line) : '&nbsp;'}</span>
        </div>
      `
    )
    .join('');
}

/* ==========================================================================
   Rendering VIEW 3: Live Tailoring Workbench & Synchronized Highlights
   ========================================================================== */
function renderLiveInspector(report) {
  els.liveScoreValue.textContent = `${report.overallScore}%`;
  els.tabLiveScoreBadge.textContent = `${report.overallScore}%`;

  if (state.baselineScore !== null) {
    const diff = report.overallScore - state.baselineScore;
    if (diff === 0) {
      els.liveDeltaValue.textContent = `Baseline (${state.baselineScore}%)`;
    } else {
      els.liveDeltaValue.textContent = `${diff > 0 ? '+' : ''}${diff} pts vs. baseline`;
    }
  }

  const currentMap = new Map(report.keywords.hard.map((k) => [k.canonical, k]));

  const reqTargets =
    state.baselineMissingRequired.length > 0
      ? state.baselineMissingRequired
      : report.keywords.missingRequired.map((k) => k.canonical);

  const actionHint =
    state.chipClickMode === 'insert'
      ? 'Click to insert at cursor (or Shift+Click to copy)'
      : 'Click to copy (or Shift+Click to insert at cursor)';

  if (reqTargets.length === 0) {
    els.liveMissingReqChips.innerHTML = `<span style="font-size: 0.8rem; color: var(--pass-ink); font-weight: 600;">✓ All required hard skills are present!</span>`;
  } else {
    els.liveMissingReqChips.innerHTML = reqTargets
      .map((canonical) => {
        const now = currentMap.get(canonical);
        const isMatched = now && now.matched;
        const copyVal = (now && now.jdFormsUsed[0]) || canonical;
        return `
          <button
            type="button"
            class="insert-chip ${isMatched ? 'is-matched' : ''}"
            data-chip-kw="${escapeHtml(copyVal)}"
            title="${escapeHtml(actionHint)}: '${escapeHtml(copyVal)}'"
          >
            <span>${isMatched ? '✓' : '+'}</span>
            <span>${escapeHtml(canonical)}</span>
          </button>
        `;
      })
      .join('');
  }

  const secTargets = state.baselineSecondaryKeywords;
  if (secTargets.length === 0) {
    els.liveSecondaryChips.innerHTML = `<span style="font-size: 0.8rem; color: var(--ink-muted);">No remaining synonym-only or preferred skill gaps.</span>`;
  } else {
    els.liveSecondaryChips.innerHTML = secTargets
      .map((item) => {
        const now = currentMap.get(item.canonical);
        const isResolved = now && now.matchType === 'exact';
        return `
          <button
            type="button"
            class="insert-chip ${isResolved ? 'is-matched' : ''}"
            data-chip-kw="${escapeHtml(item.targetPhrase)}"
            title="${escapeHtml(actionHint)}: '${escapeHtml(item.targetPhrase)}'"
          >
            <span>${isResolved ? '✓' : '+'}</span>
            <span>${escapeHtml(item.targetPhrase)}</span>
          </button>
        `;
      })
      .join('');
  }

  const imp = report.impact;
  const titleMatched =
    report.qualifications.titleMatchStatus === 'exact' ||
    report.qualifications.titleMatchStatus === 'core_match';

  els.liveHygieneSummary.innerHTML = `
    <div>${titleMatched ? '✓' : '○'} Target role title (${escapeHtml(report.targetTitle)}): <strong>${titleMatched ? 'Matched' : 'Missing'}</strong></div>
    <div>${imp.quantifiedRate >= 45 ? '✓' : '○'} Quantified bullets: <strong>${imp.quantifiedCount}/${imp.totalBullets} (${imp.quantifiedRate}%)</strong></div>
    <div>${imp.weakOpenerBullets.length === 0 ? '✓' : '○'} Passive openers remaining: <strong>${imp.weakOpenerBullets.length}</strong></div>
    <div>${imp.pronounCount === 0 && imp.clichesFound.length === 0 ? '✓' : '○'} Pronouns &amp; clichés: <strong>${imp.pronounCount + imp.clichesFound.length}</strong></div>
  `;

  renderEditorBackdropHighlights(els.liveResumeEditorTextarea.value, report);
  renderHighlightedJdReference(els.jdTextarea.value.trim(), report);
}

/* ==========================================================================
   Primary Scan Execution & 3-Tab Mode Switching
   ========================================================================== */
function runFreshScan({ saveAutoHistory = true, scrollIntoView = true, collapseIntake = true } = {}) {
  const resumeText = els.resumeTextarea.value.trim();
  const jdText = els.jdTextarea.value.trim();

  if (resumeText.length < 30) {
    setBanner('Please upload or paste your resume (at least 30 characters) before scanning.', true);
    setIntakeCollapsed(false);
    els.resumeTextarea.focus();
    return;
  }
  if (jdText.length < 40) {
    setBanner('Please paste or import a target job posting so the scanner can extract required keywords and qualifications.', true);
    setIntakeCollapsed(false);
    els.jdTextarea.focus();
    return;
  }

  setBanner('');

  const report = evaluateAtsMatch(resumeText, jdText, state.resumeFileMeta);
  state.currentReport = report;
  state.baselineResumeText = resumeText;
  state.baselineScore = report.overallScore;
  state.baselineMissingRequired = report.keywords.missingRequired.map((k) => k.canonical);
  state.baselineSecondaryKeywords = [
    ...report.keywords.synonymOnly.map((k) => ({
      canonical: k.canonical,
      targetPhrase: k.jdFormsUsed[0] || k.canonical
    })),
    ...report.keywords.missingPreferred.map((k) => ({
      canonical: k.canonical,
      targetPhrase: k.jdFormsUsed[0] || k.canonical
    }))
  ];

  els.liveResumeEditorTextarea.value = resumeText;
  state.lastEditorCursor = resumeText.length;
  updateWordCounters();

  els.resultsWorkspace.hidden = false;
  syncCategoryDropdown(report);
  renderAuditReport(report);
  renderAtsPreview(report);
  renderLiveInspector(report);

  if (collapseIntake) {
    setIntakeCollapsed(true);
  } else {
    updateCollapsedSummaryText();
  }

  scheduleDraftSave();

  if (saveAutoHistory) {
    saveScanToHistory(report, resumeText, jdText, false);
    saveDocToLibrary('resume', resumeText, state.resumeFileMeta, { notifyToast: false });
    const jdLabelHint =
      !state.jdFileMeta && report.targetTitle && report.targetTitle !== 'Target Role'
        ? report.targetTitle
        : '';
    saveDocToLibrary('jd', jdText, state.jdFileMeta, { label: jdLabelHint, notifyToast: false });
  }

  if (scrollIntoView) {
    els.resultsWorkspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function switchWorkspaceMode(mode) {
  state.activeView = mode;

  const isReport = mode === 'report';
  const isPreview = mode === 'ats-preview';
  const isEditor = mode === 'editor';

  els.tabAuditReport.classList.toggle('is-active', isReport);
  els.tabAuditReport.setAttribute('aria-selected', String(isReport));
  els.auditReportView.hidden = !isReport;

  els.tabAtsPreview.classList.toggle('is-active', isPreview);
  els.tabAtsPreview.setAttribute('aria-selected', String(isPreview));
  els.atsPreviewView.hidden = !isPreview;

  els.tabLiveEditor.classList.toggle('is-active', isEditor);
  els.tabLiveEditor.setAttribute('aria-selected', String(isEditor));
  els.liveEditorView.hidden = !isEditor;

  if (isEditor) {
    renderEditorBackdropHighlights(els.liveResumeEditorTextarea.value, state.currentReport);
    syncEditorBackdropScroll();
    els.liveResumeEditorTextarea.focus();
  }
}

/* ==========================================================================
   Formatted ATS-Safe Resume Export Modal (.docx, Printable PDF, .txt)
   ========================================================================== */
function getActiveResumeDraftText() {
  return (els.liveResumeEditorTextarea.value || els.resumeTextarea.value || '').trim();
}

function buildResumeFileSlug(draftText) {
  const doc = parseTailoredResumeToDocument(draftText);
  const nameSlug = (doc.fullName || 'resume')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const roleSlug = ((state.currentReport && state.currentReport.targetTitle) || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return roleSlug && roleSlug !== 'target-role'
    ? `${nameSlug || 'tailored'}-${roleSlug}`
    : `${nameSlug || 'tailored'}-resume`;
}

function refreshResumePreviewModal() {
  const draft = getActiveResumeDraftText();
  els.densityStandardBtn.classList.toggle('is-active', !state.exportCompact);
  els.densityCompactBtn.classList.toggle('is-active', state.exportCompact);
  els.resumePreviewViewport.innerHTML = renderFormattedResumeHtml(draft, {
    compact: state.exportCompact
  });
}

function openResumeExportModal() {
  const draft = getActiveResumeDraftText();
  if (!draft) {
    showToast('Add or scan a resume first before exporting.');
    return;
  }
  refreshResumePreviewModal();
  els.resumeExportModal.hidden = false;
}

async function handleDownloadAtsDocx() {
  const draft = getActiveResumeDraftText();
  if (!draft) return;

  try {
    const blob = await generateAtsSafeDocxBlob(draft, { compact: state.exportCompact });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${buildResumeFileSlug(draft)}.docx`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ATS-safe .docx (${state.exportCompact ? 'Compact 1-Page' : 'Standard'})`);
  } catch (err) {
    showToast(err.message || 'Unable to generate .docx file');
  }
}

function handlePrintFormattedPdfResume() {
  const draft = getActiveResumeDraftText();
  if (!draft) return;

  els.printableResumeMount.innerHTML = renderFormattedResumeHtml(draft, {
    compact: state.exportCompact
  });
  document.body.classList.add('is-printing-resume');

  const cleanup = () => {
    document.body.classList.remove('is-printing-resume');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 600);
}

function downloadTailoredResumeTxt() {
  const content = getActiveResumeDraftText();
  if (!content) return;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${buildResumeFileSlug(content)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Downloaded plain-text .txt draft');
}

/* ==========================================================================
   Local Scan History (localStorage)
   ========================================================================== */
function loadHistoryEntries() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistoryEntries(entries) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 25)));
  } catch {
    // Ignore quota errors
  }
  els.historyCountBadge.textContent = String(Math.min(entries.length, 25));
}

function saveScanToHistory(report, resumeText, jdText, notifyToast = true) {
  const entries = loadHistoryEntries();
  const signature = `${report.targetTitle}|${report.overallScore}|${resumeText.length}|${jdText.length}`;

  if (entries.length > 0 && entries[0].signature === signature) {
    if (notifyToast) showToast('This scan snapshot is already at the top of your history.');
    return;
  }

  const newEntry = {
    id: `scan_${Date.now()}`,
    signature,
    timestamp: new Date().toISOString(),
    targetTitle: report.targetTitle,
    overallScore: report.overallScore,
    verdictLabel: report.verdictTier.label,
    sourceName: report.fileMeta.fileName || 'Pasted Text',
    pillars: {
      hardSkills: report.pillars.hardSkills.score,
      parseability: report.pillars.parseability.score,
      impact: report.pillars.impact.score
    },
    resumeText,
    jdText
  };

  entries.unshift(newEntry);
  writeHistoryEntries(entries);
  renderHistoryDrawerList();
  if (notifyToast) showToast('Saved scan snapshot to local history');
}

function renderHistoryDrawerList() {
  const entries = loadHistoryEntries();
  els.historyCountBadge.textContent = String(entries.length);

  if (entries.length === 0) {
    els.historyListContainer.innerHTML = `
      <p style="font-size: 0.84rem; color: var(--ink-muted); margin-top: 0.5rem;">
        No saved scans yet. Run an ATS scan to compare your resume across multiple job postings locally.
      </p>
    `;
    return;
  }

  els.historyListContainer.innerHTML = entries
    .map((entry) => {
      const dateStr = new Date(entry.timestamp).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      });
      return `
        <div class="history-entry">
          <div class="history-entry-top">
            <span class="history-role">${escapeHtml(entry.targetTitle)}</span>
            <span class="history-score tabular" style="color: ${scoreColorCss(entry.overallScore)}">${entry.overallScore}%</span>
          </div>
          <div class="history-meta tabular">
            ${escapeHtml(entry.sourceName)} · ${escapeHtml(dateStr)}
          </div>
          <div class="history-meta tabular">
            Keywords ${entry.pillars.hardSkills}% · Parse ${entry.pillars.parseability}% · Impact ${entry.pillars.impact}%
          </div>
          <div class="history-entry-actions">
            <button type="button" class="btn btn-secondary btn-xs" data-restore-id="${escapeHtml(entry.id)}">
              Load Scan
            </button>
            <button type="button" class="btn btn-ghost btn-xs" data-delete-id="${escapeHtml(entry.id)}">
              Delete
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

function exportReportAsJson() {
  if (!state.currentReport) return;
  const slug = (state.currentReport.targetTitle || 'audit')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const payload = {
    exportedAt: new Date().toISOString(),
    generator: 'ATS Resume Scanner (Client-Side Engine)',
    overallScore: state.currentReport.overallScore,
    verdict: state.currentReport.verdictTier,
    targetTitle: state.currentReport.targetTitle,
    pillars: state.currentReport.pillars,
    platforms: state.currentReport.platforms,
    parsedProfile: {
      identity: state.currentReport.parsedProfile.identity,
      workHistory: state.currentReport.parsedProfile.workHistory,
      chronologyAlerts: state.currentReport.parsedProfile.chronologyAlerts,
      educationEntries: state.currentReport.parsedProfile.educationEntries,
      certificationsFound: state.currentReport.parsedProfile.certificationsFound
    },
    recommendations: state.currentReport.recommendations,
    missingRequiredSkills: state.currentReport.keywords.missingRequired.map((k) => k.canonical),
    missingPreferredSkills: state.currentReport.keywords.missingPreferred.map((k) => k.canonical),
    synonymMatches: state.currentReport.keywords.synonymOnly,
    parseabilityChecks: state.currentReport.parseability.checks,
    impactMetrics: {
      quantifiedRate: state.currentReport.impact.quantifiedRate,
      strongVerbRate: state.currentReport.impact.strongVerbRate,
      totalBullets: state.currentReport.impact.totalBullets
    }
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ats-audit-${slug || 'report'}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Downloaded JSON audit report');
}

/* ==========================================================================
   Event Listeners Initialization
   ========================================================================== */
function init() {
  syncThemeUi();
  els.themeToggleBtn.addEventListener('click', toggleColorTheme);

  // Populate Preset Dropdown
  els.presetSelect.innerHTML = SAMPLE_PRESETS.map(
    (p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.label)}</option>`
  ).join('');

  els.loadPresetBtn.addEventListener('click', () => {
    const selected = SAMPLE_PRESETS.find((p) => p.id === els.presetSelect.value) || SAMPLE_PRESETS[0];
    state.resumeFileMeta = null;
    state.jdFileMeta = null;
    els.resumeFilePill.hidden = true;
    els.jdFilePill.hidden = true;
    els.draftRecoveryBanner.hidden = true;
    els.resumeTextarea.value = selected.resumeText;
    els.jdTextarea.value = selected.jdText;
    updateWordCounters();
    switchWorkspaceMode('report');
    runFreshScan({ saveAutoHistory: false, scrollIntoView: true, collapseIntake: true });
    showToast(`Loaded "${selected.roleTag}" benchmark`);
  });

  // Draft Recovery Banner actions
  els.dismissDraftBannerBtn.addEventListener('click', () => {
    els.draftRecoveryBanner.hidden = true;
  });

  els.discardRecoveredDraftBtn.addEventListener('click', () => {
    els.draftRecoveryBanner.hidden = true;
    els.resetAllBtn.click();
  });

  // Collapsible Intake Controls
  els.expandIntakeBtn.addEventListener('click', () => {
    setIntakeCollapsed(false);
    els.resumeTextarea.focus();
  });

  els.collapseIntakeBtn.addEventListener('click', () => {
    if (state.currentReport) setIntakeCollapsed(true);
  });

  // Bind File Uploaders
  bindDropzone(els.resumeDropzone, els.resumeFileInput, 'resume');
  bindDropzone(els.jdDropzone, els.jdFileInput, 'jd');

  els.clearResumeFileBtn.addEventListener('click', () => {
    state.resumeFileMeta = null;
    els.resumeFilePill.hidden = true;
    showToast('Detached uploaded resume file');
  });

  els.clearJdFileBtn.addEventListener('click', () => {
    state.jdFileMeta = null;
    els.jdFilePill.hidden = true;
    showToast('Detached uploaded job posting file');
  });

  // Textarea Listeners
  els.resumeTextarea.addEventListener('input', () => {
    updateWordCounters();
    scheduleDraftSave();
  });

  els.jdTextarea.addEventListener('input', () => {
    updateWordCounters();
    scheduleDraftSave();
  });

  els.resetAllBtn.addEventListener('click', () => {
    state.resumeFileMeta = null;
    state.jdFileMeta = null;
    state.currentReport = null;
    state.baselineResumeText = '';
    state.baselineScore = null;
    state.selectedPlatformId = null;
    els.resumeFilePill.hidden = true;
    els.jdFilePill.hidden = true;
    els.draftRecoveryBanner.hidden = true;
    els.resumeTextarea.value = '';
    els.jdTextarea.value = '';
    els.liveResumeEditorTextarea.value = '';
    els.resultsWorkspace.hidden = true;
    setIntakeCollapsed(false);
    clearSavedDraft();
    setBanner('');
    updateWordCounters();
  });

  els.analyzeBtn.addEventListener('click', () => {
    els.draftRecoveryBanner.hidden = true;
    switchWorkspaceMode('report');
    runFreshScan({ saveAutoHistory: true, scrollIntoView: true, collapseIntake: true });
  });

  // 3-Tab Mode Switchers
  els.tabAuditReport.addEventListener('click', () => switchWorkspaceMode('report'));
  els.tabAtsPreview.addEventListener('click', () => switchWorkspaceMode('ats-preview'));
  els.tabLiveEditor.addEventListener('click', () => switchWorkspaceMode('editor'));

  els.jumpToLiveEditorBtn.addEventListener('click', () => {
    switchWorkspaceMode('editor');
    els.resultsWorkspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  els.jumpToAtsPreviewBtn.addEventListener('click', () => {
    switchWorkspaceMode('ats-preview');
    els.resultsWorkspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Interactive 5-Pillar Jump Navigation
  els.pillarBreakdownList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-jump-target]');
    if (!btn) return;
    const targetEl = document.getElementById(btn.dataset.jumpTarget);
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    targetEl.classList.remove('is-flashed');
    void targetEl.offsetWidth;
    targetEl.classList.add('is-flashed');
    setTimeout(() => targetEl.classList.remove('is-flashed'), 1500);
  });

  // Interactive ATS Vendor Compatibility Breakdown
  els.platformCompatibilityStrip.addEventListener('click', (e) => {
    const card = e.target.closest('[data-platform-id]');
    if (!card || !state.currentReport) return;
    const id = card.dataset.platformId;
    state.selectedPlatformId = state.selectedPlatformId === id ? null : id;
    renderPlatformStripAndBreakdown(state.currentReport);
  });

  els.platformBreakdownPanel.addEventListener('click', (e) => {
    if (e.target.closest('#closePlatformBreakdownBtn') && state.currentReport) {
      state.selectedPlatformId = null;
      renderPlatformStripAndBreakdown(state.currentReport);
    }
  });

  // Keyword Filter Pills, Search Input & Category Dropdown
  els.keywordFilterGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn || !state.currentReport) return;
    state.keywordFilter = btn.dataset.filter;
    els.keywordFilterGroup.querySelectorAll('.filter-btn').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
    renderKeywordTable(state.currentReport);
  });

  els.keywordSearchInput.addEventListener('input', () => {
    state.keywordSearch = els.keywordSearchInput.value;
    if (state.currentReport) renderKeywordTable(state.currentReport);
  });

  els.keywordCategorySelect.addEventListener('change', () => {
    state.keywordCategory = els.keywordCategorySelect.value;
    if (state.currentReport) renderKeywordTable(state.currentReport);
  });

  // Copy Keyword from Table
  els.keywordTableBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy-kw]');
    if (!btn) return;
    const kw = btn.dataset.copyKw;
    try {
      await navigator.clipboard.writeText(kw);
      showToast(`Copied "${kw}" to clipboard`);
    } catch {
      showToast(`Keyword: ${kw}`);
    }
  });

  // Live Editor Synchronized Scroll & Cursor Tracking
  const recordEditorCursor = () => {
    state.lastEditorCursor = {
      start: els.liveResumeEditorTextarea.selectionStart ?? els.liveResumeEditorTextarea.value.length,
      end: els.liveResumeEditorTextarea.selectionEnd ?? els.liveResumeEditorTextarea.value.length
    };
  };

  els.liveResumeEditorTextarea.addEventListener('scroll', syncEditorBackdropScroll);
  els.liveResumeEditorTextarea.addEventListener('keyup', recordEditorCursor);
  els.liveResumeEditorTextarea.addEventListener('mouseup', recordEditorCursor);
  els.liveResumeEditorTextarea.addEventListener('blur', recordEditorCursor);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(syncEditorBackdropScroll).observe(els.liveResumeEditorTextarea);
  }

  // Toggle Inline Highlights
  els.toggleEditorHighlightsBtn.addEventListener('click', () => {
    state.editorHighlightsOn = !state.editorHighlightsOn;
    els.toggleEditorHighlightsBtn.classList.toggle('is-toggled', state.editorHighlightsOn);
    els.toggleEditorHighlightsBtn.setAttribute('aria-pressed', String(state.editorHighlightsOn));
    els.toggleEditorHighlightsBtn.textContent = `Inline Highlights: ${state.editorHighlightsOn ? 'On' : 'Off'}`;
    renderEditorBackdropHighlights(els.liveResumeEditorTextarea.value, state.currentReport);
  });

  // Toggle Chip Click Mode (1-Click Insert vs. Copy)
  els.chipActionModeBtn.addEventListener('click', () => {
    state.chipClickMode = state.chipClickMode === 'insert' ? 'copy' : 'insert';
    els.chipActionModeBtn.textContent =
      state.chipClickMode === 'insert' ? 'Click: Insert at Cursor' : 'Click: Copy Keyword';
    if (state.currentReport) renderLiveInspector(state.currentReport);
  });

  // Live Resume Tailoring Editor (Immediate Backdrop Update + Debounced Score Recalculation)
  let liveDebounce = null;
  els.liveResumeEditorTextarea.addEventListener('input', () => {
    els.resumeTextarea.value = els.liveResumeEditorTextarea.value;
    recordEditorCursor();
    updateWordCounters();
    updateCollapsedSummaryText();
    renderEditorBackdropHighlights(els.liveResumeEditorTextarea.value, state.currentReport);
    scheduleDraftSave();

    if (liveDebounce) clearTimeout(liveDebounce);
    liveDebounce = setTimeout(() => {
      const draft = els.liveResumeEditorTextarea.value.trim();
      const jd = els.jdTextarea.value.trim();
      if (draft.length >= 20 && jd.length >= 20) {
        const updatedReport = evaluateAtsMatch(draft, jd, state.resumeFileMeta);
        state.currentReport = updatedReport;
        syncCategoryDropdown(updatedReport);
        renderAuditReport(updatedReport);
        renderAtsPreview(updatedReport);
        renderLiveInspector(updatedReport);
      }
    }, 95);
  });

  // Skill Chip Click Handler (1-Click Insert at Cursor or Copy)
  const handleChipClick = async (e) => {
    const chip = e.target.closest('[data-chip-kw]');
    if (!chip) return;
    const phrase = chip.dataset.chipKw;

    const shouldInsert =
      (state.chipClickMode === 'insert' && !e.shiftKey) ||
      (state.chipClickMode === 'copy' && e.shiftKey);

    if (shouldInsert) {
      const ta = els.liveResumeEditorTextarea;
      const saved = state.lastEditorCursor;
      const start = saved && typeof saved.start === 'number' ? saved.start : ta.value.length;
      const end = saved && typeof saved.end === 'number' ? saved.end : start;
      const before = ta.value.slice(0, start);
      const after = ta.value.slice(end);
      const spacer = before && !/[\s,;(]$/.test(before) ? ', ' : '';
      ta.value = `${before}${spacer}${phrase}${after}`;
      ta.focus();
      const cursor = (before + spacer + phrase).length;
      ta.setSelectionRange(cursor, cursor);
      state.lastEditorCursor = { start: cursor, end: cursor };
      ta.dispatchEvent(new Event('input'));
      showToast(`Inserted "${phrase}" into resume draft`);
      return;
    }

    try {
      await navigator.clipboard.writeText(phrase);
      showToast(`Copied "${phrase}" to clipboard`);
    } catch {
      showToast(`Keyword: ${phrase}`);
    }
  };

  els.liveMissingReqChips.addEventListener('click', handleChipClick);
  els.liveSecondaryChips.addEventListener('click', handleChipClick);

  els.revertResumeDraftBtn.addEventListener('click', () => {
    if (!state.baselineResumeText) return;
    els.liveResumeEditorTextarea.value = state.baselineResumeText;
    els.liveResumeEditorTextarea.dispatchEvent(new Event('input'));
    showToast('Reverted draft to initial scan baseline');
  });

  els.copyTailoredResumeBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getActiveResumeDraftText());
      showToast('Copied tailored resume text to clipboard');
    } catch {
      showToast('Select all in editor and press Ctrl/Cmd+C to copy');
    }
  });

  // Formatted Resume Export Modal & Direct Export Triggers
  els.openResumeExportModalBtn.addEventListener('click', openResumeExportModal);
  els.editorPreviewPdfResumeBtn.addEventListener('click', openResumeExportModal);
  els.editorDownloadDocxBtn.addEventListener('click', handleDownloadAtsDocx);

  els.closeResumeExportModalBtn.addEventListener('click', () => {
    els.resumeExportModal.hidden = true;
  });

  els.resumeExportModal.addEventListener('click', (e) => {
    if (e.target === els.resumeExportModal) {
      els.resumeExportModal.hidden = true;
    }
  });

  els.densityStandardBtn.addEventListener('click', () => {
    state.exportCompact = false;
    refreshResumePreviewModal();
  });

  els.densityCompactBtn.addEventListener('click', () => {
    state.exportCompact = true;
    refreshResumePreviewModal();
  });

  els.modalDownloadTxtBtn.addEventListener('click', downloadTailoredResumeTxt);
  els.modalPrintPdfResumeBtn.addEventListener('click', handlePrintFormattedPdfResume);
  els.modalDownloadDocxBtn.addEventListener('click', handleDownloadAtsDocx);

  // Audit Report Exports & Snapshot
  els.saveSnapshotBtn.addEventListener('click', () => {
    if (!state.currentReport) return;
    saveScanToHistory(
      state.currentReport,
      els.resumeTextarea.value.trim(),
      els.jdTextarea.value.trim(),
      true
    );
  });

  els.exportJsonBtn.addEventListener('click', exportReportAsJson);

  els.printReportBtn.addEventListener('click', () => {
    if (!state.currentReport) return;
    document.body.classList.remove('is-printing-resume');
    const prevFilter = state.keywordFilter;
    const prevCat = state.keywordCategory;
    const prevSearch = state.keywordSearch;
    state.keywordFilter = 'all';
    state.keywordCategory = 'all';
    state.keywordSearch = '';
    renderKeywordTable(state.currentReport);
    switchWorkspaceMode('report');
    window.print();
    state.keywordFilter = prevFilter;
    state.keywordCategory = prevCat;
    state.keywordSearch = prevSearch;
    renderKeywordTable(state.currentReport);
  });

  // History Drawer Controls
  els.openHistoryBtn.addEventListener('click', () => {
    renderHistoryDrawerList();
    els.historyDrawer.hidden = false;
  });

  els.closeHistoryBtn.addEventListener('click', () => {
    els.historyDrawer.hidden = true;
  });

  els.historyDrawer.addEventListener('click', (e) => {
    if (e.target === els.historyDrawer) {
      els.historyDrawer.hidden = true;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.resumeExportModal.hidden) {
        els.resumeExportModal.hidden = true;
      } else if (!els.historyDrawer.hidden) {
        els.historyDrawer.hidden = true;
      }
    }
  });

  els.clearHistoryBtn.addEventListener('click', () => {
    writeHistoryEntries([]);
    renderHistoryDrawerList();
    showToast('Cleared local scan history');
  });

  els.historyListContainer.addEventListener('click', (e) => {
    const restoreBtn = e.target.closest('[data-restore-id]');
    if (restoreBtn) {
      const entries = loadHistoryEntries();
      const found = entries.find((item) => item.id === restoreBtn.dataset.restoreId);
      if (found) {
        state.resumeFileMeta = null;
        state.jdFileMeta = null;
        els.resumeFilePill.hidden = true;
        els.jdFilePill.hidden = true;
        els.draftRecoveryBanner.hidden = true;
        els.resumeTextarea.value = found.resumeText;
        els.jdTextarea.value = found.jdText;
        els.historyDrawer.hidden = true;
        switchWorkspaceMode('report');
        runFreshScan({ saveAutoHistory: false, scrollIntoView: true, collapseIntake: true });
        showToast(`Restored "${found.targetTitle}" scan`);
      }
      return;
    }

    const delBtn = e.target.closest('[data-delete-id]');
    if (delBtn) {
      const entries = loadHistoryEntries().filter((item) => item.id !== delBtn.dataset.deleteId);
      writeHistoryEntries(entries);
      renderHistoryDrawerList();
    }
  });

  // Saved Recent Resumes & Job Listings (past 5 each)
  els.saveCurrentResumeBtn.addEventListener('click', () => {
    const text = els.resumeTextarea.value.trim();
    if (!text) {
      showToast('Paste or upload a resume first before saving.');
      return;
    }
    saveDocToLibrary('resume', text, state.resumeFileMeta, { notifyToast: true });
  });

  els.saveCurrentJdBtn.addEventListener('click', () => {
    const text = els.jdTextarea.value.trim();
    if (!text) {
      showToast('Paste or upload a job listing first before saving.');
      return;
    }
    const labelHint =
      !state.jdFileMeta && state.currentReport && state.currentReport.targetTitle !== 'Target Role'
        ? state.currentReport.targetTitle
        : '';
    saveDocToLibrary('jd', text, state.jdFileMeta, { label: labelHint, notifyToast: true });
  });

  const handleSavedListClick = (type, e) => {
    const removeBtn = e.target.closest('[data-remove-saved-id]');
    if (removeBtn) {
      removeSavedDoc(type, removeBtn.dataset.removeSavedId);
      return;
    }
    const loadBtn = e.target.closest('[data-load-saved-id]');
    if (loadBtn) {
      const entry = loadSavedDocs(type).find((item) => item.id === loadBtn.dataset.loadSavedId);
      if (entry) loadSavedDocIntoPane(type, entry);
    }
  };

  els.savedResumesList.addEventListener('click', (e) => handleSavedListClick('resume', e));
  els.savedJdsList.addEventListener('click', (e) => handleSavedListClick('jd', e));

  renderSavedDocsList('resume');
  renderSavedDocsList('jd');
  renderHistoryDrawerList();
  updateWordCounters();
  tryRestoreSavedDraft();
}

init();
