/**
 * ATS Resume Scanner — Interactive UI Controller
 * Connects file parsing, 5-pillar ATS evaluation, live resume tailoring workbench,
 * localStorage scan history, and JSON / Printable PDF audit exports.
 */

import { parseUploadedDocument } from './file-parser.js';
import { evaluateAtsMatch } from './ats-engine.js';
import { SAMPLE_PRESETS } from './presets.js';

const HISTORY_STORAGE_KEY = 'ats_resume_scanner_history_v1';
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 58; // r = 58 -> 364.4247

const state = {
  resumeFileMeta: null,
  jdFileMeta: null,
  baselineResumeText: '',
  baselineScore: null,
  baselineMissingRequired: [],
  baselineSecondaryKeywords: [],
  currentReport: null,
  keywordFilter: 'all',
  activeView: 'report'
};

// DOM References
const els = {
  presetSelect: document.getElementById('presetSelect'),
  loadPresetBtn: document.getElementById('loadPresetBtn'),
  statusBanner: document.getElementById('statusBanner'),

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

  resetAllBtn: document.getElementById('resetAllBtn'),
  analyzeBtn: document.getElementById('analyzeBtn'),

  resultsWorkspace: document.getElementById('resultsWorkspace'),
  tabAuditReport: document.getElementById('tabAuditReport'),
  tabLiveEditor: document.getElementById('tabLiveEditor'),
  auditReportView: document.getElementById('auditReportView'),
  liveEditorView: document.getElementById('liveEditorView'),
  jumpToLiveEditorBtn: document.getElementById('jumpToLiveEditorBtn'),

  saveSnapshotBtn: document.getElementById('saveSnapshotBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  printReportBtn: document.getElementById('printReportBtn'),

  scoreGaugeArc: document.getElementById('scoreGaugeArc'),
  overallScoreValue: document.getElementById('overallScoreValue'),
  verdictBadge: document.getElementById('verdictBadge'),
  verdictSummaryText: document.getElementById('verdictSummaryText'),
  baselineDeltaBadge: document.getElementById('baselineDeltaBadge'),
  detectedRoleHeading: document.getElementById('detectedRoleHeading'),
  scanDiagnosticMeta: document.getElementById('scanDiagnosticMeta'),
  pillarBreakdownList: document.getElementById('pillarBreakdownList'),
  platformCompatibilityStrip: document.getElementById('platformCompatibilityStrip'),

  recommendationsList: document.getElementById('recommendationsList'),
  keywordSummarySub: document.getElementById('keywordSummarySub'),
  keywordFilterGroup: document.getElementById('keywordFilterGroup'),
  keywordTableBody: document.getElementById('keywordTableBody'),
  softSkillsFooter: document.getElementById('softSkillsFooter'),
  parseabilityChecksList: document.getElementById('parseabilityChecksList'),
  qualificationsList: document.getElementById('qualificationsList'),
  impactStatsRow: document.getElementById('impactStatsRow'),
  bulletIssuesContainer: document.getElementById('bulletIssuesContainer'),

  liveResumeEditorTextarea: document.getElementById('liveResumeEditorTextarea'),
  liveEditorWordMeta: document.getElementById('liveEditorWordMeta'),
  revertResumeDraftBtn: document.getElementById('revertResumeDraftBtn'),
  copyTailoredResumeBtn: document.getElementById('copyTailoredResumeBtn'),
  downloadTailoredTxtBtn: document.getElementById('downloadTailoredTxtBtn'),
  liveScoreValue: document.getElementById('liveScoreValue'),
  liveDeltaValue: document.getElementById('liveDeltaValue'),
  liveMissingReqChips: document.getElementById('liveMissingReqChips'),
  liveSecondaryChips: document.getElementById('liveSecondaryChips'),
  liveHygieneSummary: document.getElementById('liveHygieneSummary'),
  liveJdReferenceBox: document.getElementById('liveJdReferenceBox'),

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

function scoreColorHex(score) {
  if (score >= 75) return 'hsl(158, 56%, 34%)';
  if (score >= 52) return 'hsl(35, 84%, 43%)';
  return 'hsl(8, 65%, 48%)';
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

    updateWordCounters();
    setBanner('');
    showToast(`Loaded ${file.name}`);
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
   Rendering Full ATS Audit Report
   ========================================================================== */
function renderAuditReport(report) {
  // 1. Overall Score Gauge
  const score = report.overallScore;
  const dashOffset = GAUGE_CIRCUMFERENCE * (1 - score / 100);
  els.scoreGaugeArc.style.strokeDasharray = `${GAUGE_CIRCUMFERENCE.toFixed(2)}`;
  els.scoreGaugeArc.style.strokeDashoffset = `${dashOffset.toFixed(2)}`;
  els.scoreGaugeArc.style.stroke = scoreColorHex(score);
  els.overallScoreValue.textContent = `${score}%`;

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

  // 2. Target Role & Diagnostic Metadata
  els.detectedRoleHeading.textContent = report.targetTitle;
  const sourceLabel =
    report.fileMeta.sourceType === 'paste'
      ? 'Plain Text Input'
      : `${report.fileMeta.fileName} (${report.fileMeta.sourceType.toUpperCase()})`;
  els.scanDiagnosticMeta.textContent = `${sourceLabel} · ${report.wordCount} words · Audited in ${report.computedInMs}ms`;

  // 3. 5 Weighted Pillars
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
        <div class="pillar-row">
          <div class="pillar-name">
            <span>${escapeHtml(p.label)}</span>
            <span class="pillar-weight tabular">${p.weight}% wt · ${escapeHtml(subDetail)}</span>
          </div>
          <div class="bar-track" role="progressbar" aria-valuenow="${p.score}" aria-valuemin="0" aria-valuemax="100">
            <div class="bar-fill ${scoreToneClass(p.score)}" style="width: ${p.score}%"></div>
          </div>
          <div class="pillar-score tabular">${p.score}%</div>
        </div>
      `;
    })
    .join('');

  // 4. Simulated ATS Platform Strip
  els.platformCompatibilityStrip.innerHTML = report.platforms
    .map(
      (plat) => `
      <div class="platform-cell">
        <div class="platform-top">
          <span class="platform-name">${escapeHtml(plat.name)}</span>
          <span class="platform-val tabular" style="color: ${scoreColorHex(plat.score)}">${plat.score}%</span>
        </div>
        <span class="platform-note">${escapeHtml(plat.note)}</span>
      </div>
    `
    )
    .join('');

  // 5. Prioritized Recommendations
  if (report.recommendations.length === 0) {
    els.recommendationsList.innerHTML = `
      <li class="action-item">
        <span class="gain-tag prio-low">Ready</span>
        <div>
          <p class="action-title">Strong alignment across all five ATS pillars</p>
          <p class="action-desc">Your resume covers required hard skills, clean single-column formatting, and measurable bullet outcomes.</p>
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

  // 6. Keyword Matrix & Filter Counts
  renderKeywordTable(report);

  // 7. Soft Skills Footer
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

  // 8. Parseability & Structure Checks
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

  // 9. Qualifications & Role Gates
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

  // 10. Measurable Impact & Bullet Audit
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
      <div style="font-size: 0.85rem; color: var(--pass-ink); font-weight: 500;">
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

  // Update button counts
  document.getElementById('kwFilterAll').textContent = `All (${allHard.length})`;
  document.getElementById('kwFilterMissingReq').textContent = `Missing Required (${missingReqTotal})`;
  document.getElementById('kwFilterSynonym').textContent = `Synonym Only (${synTotal})`;
  document.getElementById('kwFilterMatched').textContent = `Matched (${matchedTotal})`;

  const filtered = allHard.filter((kw) => {
    if (state.keywordFilter === 'missing-req') return !kw.matched && kw.priority === 'required';
    if (state.keywordFilter === 'synonym') return kw.matchType === 'synonym';
    if (state.keywordFilter === 'matched') return kw.matched;
    return true;
  });

  if (filtered.length === 0) {
    els.keywordTableBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 1.5rem; color: var(--ink-muted);">
          No keywords match this filter view.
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
          : `<span class="status-pill st-neutral" style="opacity:0.78;">Preferred</span>`;

      const placementText = !kw.matched
        ? '—'
        : kw.inExperienceContext
          ? 'In Experience & Skills'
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
          <td>${prioBadge}</td>
          <td>${statusBadge}</td>
          <td class="tabular" style="font-family: var(--font-mono); font-size: 0.79rem;">
            ${kw.jdCount}× JD · ${kw.resumeCount}× Res
          </td>
          <td style="font-size: 0.8rem; color: var(--ink-secondary);">${escapeHtml(placementText)}</td>
          <td><div class="kw-snippet">${escapeHtml(kw.snippet || 'Mentioned in job posting')}</div></td>
        </tr>
      `;
    })
    .join('');
}

/* ==========================================================================
   Rendering Live Tailoring Workbench
   ========================================================================== */
function renderLiveInspector(report) {
  els.liveScoreValue.textContent = `${report.overallScore}%`;

  if (state.baselineScore !== null) {
    const diff = report.overallScore - state.baselineScore;
    if (diff === 0) {
      els.liveDeltaValue.textContent = `Baseline (${state.baselineScore}%)`;
    } else {
      els.liveDeltaValue.textContent = `${diff > 0 ? '+' : ''}${diff} pts vs. baseline`;
    }
  }

  // Cross-reference current keyword status against baseline missing required list
  const currentMap = new Map(report.keywords.hard.map((k) => [k.canonical, k]));

  const reqTargets =
    state.baselineMissingRequired.length > 0
      ? state.baselineMissingRequired
      : report.keywords.missingRequired.map((k) => k.canonical);

  if (reqTargets.length === 0) {
    els.liveMissingReqChips.innerHTML = `<span style="font-size: 0.8rem; color: var(--pass-ink);">✓ All required hard skills are present!</span>`;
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
            title="Click to copy '${escapeHtml(copyVal)}' (Shift+Click to insert at cursor)"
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
            title="Click to copy exact JD phrasing '${escapeHtml(item.targetPhrase)}'"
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

  els.liveJdReferenceBox.textContent = els.jdTextarea.value.trim();
}

/* ==========================================================================
   Primary Scan Execution & Mode Switching
   ========================================================================== */
function runFreshScan({ saveAutoHistory = true, scrollIntoView = true } = {}) {
  const resumeText = els.resumeTextarea.value.trim();
  const jdText = els.jdTextarea.value.trim();

  if (resumeText.length < 30) {
    setBanner('Please upload or paste your resume (at least 30 characters) before scanning.', true);
    els.resumeTextarea.focus();
    return;
  }
  if (jdText.length < 40) {
    setBanner('Please paste or import a target job posting so the scanner can extract required keywords and qualifications.', true);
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
  updateWordCounters();

  els.resultsWorkspace.hidden = false;
  renderAuditReport(report);
  renderLiveInspector(report);

  if (saveAutoHistory) {
    saveScanToHistory(report, resumeText, jdText, false);
  }

  if (scrollIntoView) {
    els.resultsWorkspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function switchWorkspaceMode(mode) {
  state.activeView = mode;
  const isReport = mode === 'report';

  els.tabAuditReport.classList.toggle('is-active', isReport);
  els.tabAuditReport.setAttribute('aria-selected', String(isReport));
  els.auditReportView.hidden = !isReport;

  els.tabLiveEditor.classList.toggle('is-active', !isReport);
  els.tabLiveEditor.setAttribute('aria-selected', String(!isReport));
  els.liveEditorView.hidden = isReport;

  if (!isReport) {
    els.liveResumeEditorTextarea.focus();
  }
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
    // Ignore storage quota issues gracefully
  }
  els.historyCountBadge.textContent = String(Math.min(entries.length, 25));
}

function saveScanToHistory(report, resumeText, jdText, notifyToast = true) {
  const entries = loadHistoryEntries();
  const signature = `${report.targetTitle}|${report.overallScore}|${resumeText.length}|${jdText.length}`;

  // Avoid consecutive identical duplicates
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
      <p style="font-size: 0.85rem; color: var(--ink-muted); margin-top: 0.5rem;">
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
            <span class="history-score tabular" style="color: ${scoreColorHex(entry.overallScore)}">${entry.overallScore}%</span>
          </div>
          <div class="history-meta tabular">
            ${escapeHtml(entry.sourceName)} · ${escapeHtml(dateStr)}
          </div>
          <div class="history-meta tabular">
            Keywords ${entry.pillars.hardSkills}% · Parse ${entry.pillars.parseability}% · Impact ${entry.pillars.impact}%
          </div>
          <div class="history-entry-actions">
            <button type="button" class="btn btn-secondary" style="padding: 0.35rem 0.7rem; font-size: 0.78rem;" data-restore-id="${escapeHtml(entry.id)}">
              Load Scan
            </button>
            <button type="button" class="btn btn-ghost" style="padding: 0.35rem 0.65rem; font-size: 0.78rem;" data-delete-id="${escapeHtml(entry.id)}">
              Delete
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

/* ==========================================================================
   Export Helpers (JSON Audit, Printable PDF, Tailored TXT)
   ========================================================================== */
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

function downloadTailoredResumeTxt() {
  const content = els.liveResumeEditorTextarea.value.trim() || els.resumeTextarea.value.trim();
  if (!content) return;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tailored-resume.txt';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Downloaded tailored-resume.txt');
}

/* ==========================================================================
   Event Listeners Initialization
   ========================================================================== */
function init() {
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
    els.resumeTextarea.value = selected.resumeText;
    els.jdTextarea.value = selected.jdText;
    updateWordCounters();
    switchWorkspaceMode('report');
    runFreshScan({ saveAutoHistory: false, scrollIntoView: true });
    showToast(`Loaded "${selected.roleTag}" benchmark`);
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
  });

  els.jdTextarea.addEventListener('input', () => {
    updateWordCounters();
  });

  els.resetAllBtn.addEventListener('click', () => {
    state.resumeFileMeta = null;
    state.jdFileMeta = null;
    state.currentReport = null;
    els.resumeFilePill.hidden = true;
    els.jdFilePill.hidden = true;
    els.resumeTextarea.value = '';
    els.jdTextarea.value = '';
    els.resultsWorkspace.hidden = true;
    setBanner('');
    updateWordCounters();
  });

  els.analyzeBtn.addEventListener('click', () => {
    switchWorkspaceMode('report');
    runFreshScan({ saveAutoHistory: true, scrollIntoView: true });
  });

  // Mode Tabs
  els.tabAuditReport.addEventListener('click', () => switchWorkspaceMode('report'));
  els.tabLiveEditor.addEventListener('click', () => switchWorkspaceMode('editor'));
  els.jumpToLiveEditorBtn.addEventListener('click', () => {
    switchWorkspaceMode('editor');
    els.resultsWorkspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Keyword Filter Group
  els.keywordFilterGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn || !state.currentReport) return;
    state.keywordFilter = btn.dataset.filter;
    els.keywordFilterGroup.querySelectorAll('.filter-btn').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
    renderKeywordTable(state.currentReport);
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

  // Live Resume Tailoring Editor (Debounced Real-Time Recalculation)
  let liveDebounce = null;
  els.liveResumeEditorTextarea.addEventListener('input', () => {
    els.resumeTextarea.value = els.liveResumeEditorTextarea.value;
    updateWordCounters();

    if (liveDebounce) clearTimeout(liveDebounce);
    liveDebounce = setTimeout(() => {
      const draft = els.liveResumeEditorTextarea.value.trim();
      const jd = els.jdTextarea.value.trim();
      if (draft.length >= 20 && jd.length >= 20) {
        const updatedReport = evaluateAtsMatch(draft, jd, state.resumeFileMeta);
        state.currentReport = updatedReport;
        renderAuditReport(updatedReport);
        renderLiveInspector(updatedReport);
      }
    }, 110);
  });

  // Click or Shift+Click Keyword Chips in Live Inspector
  const handleChipClick = async (e) => {
    const chip = e.target.closest('[data-chip-kw]');
    if (!chip) return;
    const phrase = chip.dataset.chipKw;

    if (e.shiftKey) {
      const ta = els.liveResumeEditorTextarea;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      const before = ta.value.slice(0, start);
      const after = ta.value.slice(end);
      const spacer = before && !/[\s,;(]$/.test(before) ? ', ' : '';
      ta.value = `${before}${spacer}${phrase}${after}`;
      ta.focus();
      const cursor = (before + spacer + phrase).length;
      ta.setSelectionRange(cursor, cursor);
      ta.dispatchEvent(new Event('input'));
      showToast(`Inserted "${phrase}" into draft`);
      return;
    }

    try {
      await navigator.clipboard.writeText(phrase);
      showToast(`Copied "${phrase}" (Tip: Shift+Click inserts at cursor)`);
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
      await navigator.clipboard.writeText(els.liveResumeEditorTextarea.value);
      showToast('Copied tailored resume text to clipboard');
    } catch {
      showToast('Select all in editor and press Ctrl/Cmd+C to copy');
    }
  });

  els.downloadTailoredTxtBtn.addEventListener('click', downloadTailoredResumeTxt);

  // Exports & Snapshot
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
    const prevFilter = state.keywordFilter;
    state.keywordFilter = 'all';
    renderKeywordTable(state.currentReport);
    switchWorkspaceMode('report');
    window.print();
    state.keywordFilter = prevFilter;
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
    if (e.key === 'Escape' && !els.historyDrawer.hidden) {
      els.historyDrawer.hidden = true;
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
        els.resumeTextarea.value = found.resumeText;
        els.jdTextarea.value = found.jdText;
        els.historyDrawer.hidden = true;
        switchWorkspaceMode('report');
        runFreshScan({ saveAutoHistory: false, scrollIntoView: true });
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

  renderHistoryDrawerList();
  updateWordCounters();
}

init();
