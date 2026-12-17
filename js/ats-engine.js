/**
 * Core Client-Side ATS Scoring & Diagnostic Engine
 * Evaluates Resume vs. Job Posting across 5 industry-standard ATS pillars:
 * 1. Hard Skills & Keyword Alignment (35%)
 * 2. Role, Experience & Semantic Fit (15%)
 * 3. Soft Skills & Core Competencies (10%)
 * 4. ATS Parseability & Section Compliance (20%)
 * 5. Measurable Impact & Recruiter Readability (20%)
 */

import {
  HARD_SKILL_TAXONOMY,
  SOFT_SKILLS_TAXONOMY,
  CERTIFICATIONS_LIST,
  STRONG_ACTION_VERBS,
  WEAK_BULLET_OPENERS,
  CLICHE_BUZZWORDS,
  STOPWORDS,
  JD_BOILERPLATE_LINE_PATTERNS
} from './taxonomy.js';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Boundary-safe term matcher that handles punctuation tokens like C++, C#, .NET, Node.js, CI/CD
 */
function buildTermRegex(term) {
  const escaped = escapeRegex(term.trim()).replace(/\s+/g, '\\s+');
  const startsWord = /^[A-Za-z0-9]/.test(term.trim());
  const endsWord = /[A-Za-z0-9]$/.test(term.trim());
  const prefix = startsWord ? '(?<![A-Za-z0-9_+#.])' : '(?:^|[\\s([,/|-])';
  const suffix = endsWord ? '(?![A-Za-z0-9_+#])' : '(?=$|[\\s)\\],.;:/|-])';
  return new RegExp(`${prefix}${escaped}${suffix}`, 'gi');
}

function countRegexMatches(text, regex) {
  if (!text) return 0;
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

/**
 * Strip EEO, benefits, and legal footer noise from Job Postings so keyword metrics stay clean.
 */
function cleanJobDescription(rawJd) {
  const lines = (rawJd || '').split(/\r?\n/);
  const kept = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push('');
      continue;
    }
    if (JD_BOILERPLATE_LINE_PATTERNS.some((pat) => pat.test(trimmed))) {
      continue;
    }
    kept.push(line);
  }
  return kept.join('\n').trim();
}

/**
 * Split job posting lines into Required vs. Preferred context buckets
 */
function splitJdPriorityZones(cleanJd) {
  const lines = cleanJd.split(/\r?\n/);
  let currentZone = 'required';
  const requiredLines = [];
  const preferredLines = [];

  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;

    if (
      /^(?:#+\s*)?(?:preferred|nice[\s-]to[\s-]have|bonus|desired|pluses|optional|what sets you apart)\b/i.test(t) &&
      t.length < 75
    ) {
      currentZone = 'preferred';
      continue;
    }
    if (
      /^(?:#+\s*)?(?:required|requirements|minimum qualifications|basic qualifications|must[\s-]have|what you['’]ll bring|what we['’]re looking for|responsibilities|what you will do|key qualifications)\b/i.test(
        t
      ) &&
      t.length < 80
    ) {
      currentZone = 'required';
      continue;
    }

    if (/\b(?:nice to have|preferred|bonus points?|is a plus|a plus)\b/i.test(t)) {
      preferredLines.push(t);
    } else if (currentZone === 'preferred') {
      preferredLines.push(t);
    } else {
      requiredLines.push(t);
    }
  }

  return {
    requiredText: requiredLines.join('\n'),
    preferredText: preferredLines.join('\n'),
    allLines: lines.map((l) => l.trim()).filter(Boolean)
  };
}

/**
 * Find first snippet sentence in JD mentioning any alias of a skill
 */
function findContextSnippet(lines, regexList) {
  for (const line of lines) {
    if (regexList.some((rx) => { rx.lastIndex = 0; return rx.test(line); })) {
      const cleaned = line.replace(/^[-•*▪‣◦\d.)\s]+/, '').trim();
      return cleaned.length > 145 ? `${cleaned.slice(0, 142)}...` : cleaned;
    }
  }
  return '';
}

/**
 * Dynamic extractor for niche / specialized domain terms (acronyms, technical frameworks, standards)
 * present in the JD that aren't in the curated static dictionary.
 */
function extractDynamicDomainKeywords(cleanJd, alreadyMatchedAliases, targetTitle = '') {
  const dynamicTerms = new Map();

  // Build sub-token exclusion set from already matched taxonomy terms and job title
  const coveredTokens = new Set();
  for (const alias of alreadyMatchedAliases) {
    coveredTokens.add(alias.toLowerCase());
    for (const part of alias.toLowerCase().split(/[^a-z0-9+#]+/)) {
      if (part.length >= 2) coveredTokens.add(part);
    }
  }
  for (const part of (targetTitle || '').toLowerCase().split(/[^a-z0-9+#]+/)) {
    if (part.length >= 2) coveredTokens.add(part);
  }

  // 1. Capture uppercase technical acronyms / CamelCase tools (e.g., SolidWorks, HL7, FHIR, SCADA, MATLAB, VHDL, ANSYS, RevPAR)
  const acronymAndCamelMatches = cleanJd.match(
    /\b(?:[A-Z]{2,6}(?:[-/][A-Z0-9]{1,5})?|[A-Z][a-z]+[A-Z][A-Za-z0-9+.#]*)\b/g
  ) || [];

  const ignoredAcronyms = new Set([
    'THE', 'AND', 'FOR', 'WITH', 'YOU', 'OUR', 'ARE', 'THIS', 'THAT', 'FROM', 'WILL', 'HAVE',
    'YOUR', 'WORK', 'TEAM', 'ROLE', 'MUST', 'PLUS', 'FULL', 'TIME', 'PART', 'YEAR', 'DAYS',
    'EEO', 'USA', 'USD', 'PTO', 'FAQ', 'LLC', 'INC', 'CORP', 'CEO', 'CTO', 'CFO', 'VP', 'HR',
    'BA', 'BS', 'MS', 'MA', 'MBA', 'PHD', 'II', 'III', 'IV', 'IT', 'QA', 'PR'
  ]);

  const genericRoleWords = new Set([
    'analyst', 'engineer', 'engineering', 'developer', 'development', 'manager', 'management',
    'specialist', 'director', 'coordinator', 'architect', 'consultant', 'associate', 'senior',
    'junior', 'principal', 'staff', 'lead', 'operations', 'product', 'business', 'technical',
    'software', 'systems', 'system', 'enterprise', 'corporate', 'solutions', 'services', 'hybrid',
    'qualifications', 'responsibilities', 'overview', 'summary', 'location', 'title', 'department'
  ]);

  for (const raw of acronymAndCamelMatches) {
    const norm = raw.trim();
    const lower = norm.toLowerCase();
    if (norm.length < 3 || ignoredAcronyms.has(norm.toUpperCase())) continue;
    if (STOPWORDS.has(lower) || coveredTokens.has(lower) || genericRoleWords.has(lower)) continue;

    const entry = dynamicTerms.get(lower) || { term: norm, count: 0 };
    entry.count += 1;
    dynamicTerms.set(lower, entry);
  }

  // 2. Capture repeated domain noun-bigrams in requirement lines (appearing >= 2 times)
  const words = cleanJd
    .replace(/[^A-Za-z0-9+#./-\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3);

  const bigramCounts = new Map();
  for (let i = 0; i < words.length - 1; i++) {
    const w1 = words[i].toLowerCase();
    const w2 = words[i + 1].toLowerCase();
    if (STOPWORDS.has(w1) || STOPWORDS.has(w2)) continue;
    if (genericRoleWords.has(w1) || genericRoleWords.has(w2)) continue;
    if (/^\d+$/.test(w1) || /^\d+$/.test(w2)) continue;
    if (coveredTokens.has(w1) || coveredTokens.has(w2)) continue;
    const bg = `${w1} ${w2}`;
    if (alreadyMatchedAliases.has(bg)) continue;
    bigramCounts.set(bg, (bigramCounts.get(bg) || 0) + 1);
  }

  const results = [];

  for (const [lower, info] of dynamicTerms.entries()) {
    if (info.count >= 2) {
      results.push({
        canonical: info.term,
        category: 'Domain Term',
        aliases: [lower]
      });
      coveredTokens.add(lower);
    }
  }

  const sortedBigrams = [...bigramCounts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  for (const [bg] of sortedBigrams) {
    const titleCased = bg
      .split(' ')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
    results.push({
      canonical: titleCased,
      category: 'Domain Concept',
      aliases: [bg]
    });
  }

  return results;
}

/**
 * Lightweight Porter-style suffix stemmer for TF-IDF semantic cosine similarity
 */
function stemWord(word) {
  let w = word.toLowerCase().replace(/[^a-z0-9+#]/g, '');
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ation') && w.length > 7) return w.slice(0, -5);
  if (w.endsWith('ment') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ness') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

function computeCosineSimilarity(resumeText, jdText) {
  const tokenize = (txt) => {
    const tokens = txt
      .toLowerCase()
      .replace(/[^a-z0-9+#/-\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t))
      .map(stemWord)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t));

    const features = [...tokens];
    for (let i = 0; i < tokens.length - 1; i++) {
      features.push(`${tokens[i]}_${tokens[i + 1]}`);
    }
    return features;
  };

  const resTokens = tokenize(resumeText);
  const jdTokens = tokenize(jdText);
  if (!resTokens.length || !jdTokens.length) return 0;

  const freq = (arr) => {
    const m = new Map();
    for (const t of arr) m.set(t, (m.get(t) || 0) + 1);
    return m;
  };

  const resFreq = freq(resTokens);
  const jdFreq = freq(jdTokens);
  const vocab = new Set([...resFreq.keys(), ...jdFreq.keys()]);

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const term of vocab) {
    // Sublinear TF scaling (1 + ln(tf)) prevents boilerplate repetition from skewing similarity
    const a = resFreq.has(term) ? 1 + Math.log(resFreq.get(term)) : 0;
    const b = jdFreq.has(term) ? 1 + Math.log(jdFreq.get(term)) : 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Segment resume into recognized ATS sections and extract individual bullet lines.
 */
function parseResumeStructure(resumeText) {
  const lines = (resumeText || '').split(/\r?\n/);

  const sectionPatterns = {
    summary: /^(?:professional\s+summary|executive\s+summary|summary|profile|objective|career\s+objective|about\s+me)\s*:?$/i,
    experience: /^(?:work\s+experience|professional\s+experience|experience|employment\s+history|career\s+history|relevant\s+experience|work\s+history)\s*:?$/i,
    education: /^(?:education|academic\s+background|academics|education\s*&\s*training)\s*:?$/i,
    skills: /^(?:technical\s+skills|core\s+competencies|skills|skills\s*&\s*technologies|technologies|areas\s+of\s+expertise|skills\s*&\s*certifications)\s*:?$/i,
    projects: /^(?:projects|technical\s+projects|selected\s+projects|personal\s+projects|academic\s+projects|key\s+projects)\s*:?$/i,
    certifications: /^(?:certifications|licenses\s*&\s*certifications|certifications\s*&\s*training|credentials)\s*:?$/i
  };

  const sections = {
    header: [],
    summary: [],
    experience: [],
    education: [],
    skills: [],
    projects: [],
    certifications: [],
    other: []
  };

  const detectedHeadings = {};
  let currentSection = 'header';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Normalize potential decorative heading characters
    const cleanHeadingCandidate = trimmed.replace(/^[-—–=_#*|\s]+|[-—–=_#*|\s:]+$/g, '').trim();
    let matchedSection = null;

    if (cleanHeadingCandidate.length <= 45) {
      for (const [secKey, pat] of Object.entries(sectionPatterns)) {
        if (pat.test(cleanHeadingCandidate)) {
          matchedSection = secKey;
          if (!detectedHeadings[secKey]) {
            detectedHeadings[secKey] = cleanHeadingCandidate;
          }
          break;
        }
      }
    }

    if (matchedSection) {
      currentSection = matchedSection;
      // Also check combined headings like "Skills & Certifications"
      if (/skills\s*&\s*certifications/i.test(cleanHeadingCandidate)) {
        detectedHeadings.certifications = cleanHeadingCandidate;
      }
      continue;
    }

    sections[currentSection].push(trimmed);
  }

  // Extract experience & project bullets
  const bulletSources = [...sections.experience, ...sections.projects];
  const explicitBulletRegex = /^(?:[-•*▪‣◦▸▹►–—]|\d+\.)\s+(.+)/;
  const bullets = [];

  for (const line of bulletSources) {
    const m = line.match(explicitBulletRegex);
    if (m && m[1].trim().length > 12) {
      bullets.push(m[1].trim());
    } else if (
      line.split(/\s+/).length >= 8 &&
      !/\b(?:19|20)\d{2}\b/.test(line) &&
      STRONG_ACTION_VERBS.has(line.split(/\s+/)[0].toLowerCase().replace(/[^a-z-]/g, ''))
    ) {
      // Also catch clean PDF-extracted action-verb lines where bullet glyph was stripped
      bullets.push(line);
    }
  }

  // Fallback if resume didn't use standard headings: scan whole text for bullet lines
  if (bullets.length === 0) {
    for (const rawLine of lines) {
      const m = rawLine.trim().match(explicitBulletRegex);
      if (m && m[1].trim().length > 15) {
        bullets.push(m[1].trim());
      }
    }
  }

  return { sections, detectedHeadings, bullets };
}

/**
 * Extract target job title from Job Posting
 */
function extractTargetJobTitle(cleanJd) {
  const lines = cleanJd
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return '';

  // Check explicit "Job Title: ..." or "Role: ..."
  for (const line of lines.slice(0, 12)) {
    const explicit = line.match(/^(?:job\s+title|position|role|title)\s*:\s*(.+)$/i);
    if (explicit && explicit[1].trim().length <= 70) {
      return explicit[1].trim().replace(/\s*[-|–—]\s*(?:remote|hybrid|onsite).*$/i, '');
    }
  }

  // Otherwise use first concise line that looks like a job title
  const roleNouns =
    /\b(?:engineer|developer|analyst|manager|architect|specialist|designer|scientist|consultant|administrator|director|coordinator|lead|intern|associate|officer|technician|researcher|accountant|strategist|operator)\b/i;

  for (const line of lines.slice(0, 6)) {
    const cleaned = line
      .replace(/^#+\s*/, '')
      .replace(/\s*[-|–—(]\s*(?:remote|hybrid|on-site|full-time|contract).*$/i, '')
      .trim();
    if (cleaned.length >= 4 && cleaned.length <= 68 && roleNouns.test(cleaned)) {
      return cleaned;
    }
  }

  return lines[0].length <= 65 ? lines[0].replace(/^#+\s*/, '').trim() : '';
}

/**
 * Parse employment date ranges in resume to estimate years of experience and date consistency
 */
function analyzeDatesAndExperience(resumeText, experienceLines) {
  const monthMap = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
    sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
  };

  const now = new Date();
  const currentMonths = now.getFullYear() * 12 + now.getMonth();

  const textToScan = experienceLines.length >= 2 ? experienceLines.join('\n') : resumeText;

  // Match Month YYYY - Month YYYY / Present OR MM/YYYY - MM/YYYY / Present OR YYYY - YYYY
  const monthRangeRx =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+((?:19|20)\d{2})\s*(?:[-–—]|to)\s*(?:(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+((?:19|20)\d{2})|(Present|Current|Now))\b/gi;

  const slashRangeRx =
    /\b(0?[1-9]|1[0-2])\/((?:19|20)\d{2})\s*(?:[-–—]|to)\s*(?:(0?[1-9]|1[0-2])\/((?:19|20)\d{2})|(Present|Current|Now))\b/gi;

  const yearOnlyRangeRx =
    /(?<![/\w])((?:19|20)\d{2})\s*(?:[-–—]|to)\s*((?:19|20)\d{2}|Present|Current|Now)(?![/\w])/gi;

  const intervals = [];
  const stylesUsed = new Set();

  let m;
  while ((m = monthRangeRx.exec(textToScan)) !== null) {
    stylesUsed.add('month-year');
    const start = parseInt(m[2], 10) * 12 + (monthMap[m[1].toLowerCase()] ?? 0);
    const end = m[5]
      ? currentMonths
      : parseInt(m[4], 10) * 12 + (monthMap[m[3].toLowerCase()] ?? 0);
    if (end >= start) intervals.push([start, Math.min(end, currentMonths)]);
  }

  while ((m = slashRangeRx.exec(textToScan)) !== null) {
    stylesUsed.add('numeric-slash');
    const start = parseInt(m[2], 10) * 12 + (parseInt(m[1], 10) - 1);
    const end = m[5]
      ? currentMonths
      : parseInt(m[4], 10) * 12 + (parseInt(m[3], 10) - 1);
    if (end >= start) intervals.push([start, Math.min(end, currentMonths)]);
  }

  if (intervals.length === 0) {
    while ((m = yearOnlyRangeRx.exec(textToScan)) !== null) {
      stylesUsed.add('year-only');
      const start = parseInt(m[1], 10) * 12;
      const end = /present|current|now/i.test(m[2])
        ? currentMonths
        : parseInt(m[2], 10) * 12 + 6;
      if (end >= start) intervals.push([start, Math.min(end, currentMonths)]);
    }
  }

  // Merge overlapping month intervals
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const iv of intervals) {
    if (!merged.length || iv[0] > merged[merged.length - 1][1]) {
      merged.push([...iv]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
    }
  }

  const totalMonths = merged.reduce((acc, [s, e]) => acc + Math.max(1, e - s + 1), 0);
  let estimatedYears = Math.round((totalMonths / 12) * 10) / 10;

  // Also check explicit "X+ years of experience" in resume summary
  const explicitResYears = resumeText.match(/\b(\d{1,2})\+?\s*years?\s+of\s+(?:\w+\s+){0,2}experience\b/i);
  if (explicitResYears) {
    estimatedYears = Math.max(estimatedYears, parseInt(explicitResYears[1], 10));
  }

  return {
    rangeCount: intervals.length,
    stylesUsed: [...stylesUsed],
    isConsistentFormat: stylesUsed.size <= 1 && !stylesUsed.has('year-only'),
    hasYearOnlyDates: stylesUsed.has('year-only'),
    estimatedYears
  };
}

/**
 * Extract required years of experience and degree level from Job Posting
 */
function extractJdQualifications(cleanJd) {
  let requiredYears = null;
  const yearMatches = [
    ...cleanJd.matchAll(/\b(\d{1,2})\s*(?:\+|-\s*\d{1,2})?\s*years?\s+(?:of\s+)?(?:relevant\s+|professional\s+|hands-on\s+|industry\s+)?experience\b/gi)
  ];
  if (yearMatches.length > 0) {
    const nums = yearMatches.map((m) => parseInt(m[1], 10)).filter((n) => n >= 1 && n <= 20);
    if (nums.length) requiredYears = Math.min(...nums);
  }

  let requiredDegree = null;
  if (/\b(?:ph\.?d\.?|doctorate)\b/i.test(cleanJd)) {
    requiredDegree = { level: 3, label: "Doctorate / Ph.D." };
  } else if (/\b(?:master['’]?s|m\.s\.|m\.a\.|mba)\b/i.test(cleanJd) && !/master['’]?s\s+preferred/i.test(cleanJd)) {
    requiredDegree = { level: 2, label: "Master's Degree" };
  } else if (/\b(?:bachelor['’]?s|b\.s\.|b\.a\.|bs\/ba|undergraduate degree|four-year degree)\b/i.test(cleanJd)) {
    requiredDegree = { level: 1, label: "Bachelor's Degree" };
  }

  const requiredCerts = CERTIFICATIONS_LIST.filter((cert) =>
    cert.patterns.some((p) => p.test(cleanJd))
  );

  return { requiredYears, requiredDegree, requiredCerts };
}

function detectResumeDegreeLevel(resumeText) {
  if (/\b(?:ph\.?d\.?|doctor of philosophy|doctorate)\b/i.test(resumeText)) {
    return { level: 3, label: 'Ph.D. / Doctorate' };
  }
  if (/\b(?:master of|master['’]?s|m\.s\.|m\.a\.|m\.eng\.|mba)\b/i.test(resumeText)) {
    return { level: 2, label: "Master's Degree" };
  }
  if (/\b(?:bachelor of|bachelor['’]?s|b\.s\.|b\.a\.|b\.eng\.|b\.sc\.)\b/i.test(resumeText)) {
    return { level: 1, label: "Bachelor's Degree" };
  }
  if (/\b(?:associate of|associate['’]?s|a\.s\.|a\.a\.)\b/i.test(resumeText)) {
    return { level: 0.5, label: "Associate's Degree" };
  }
  return { level: 0, label: 'Not Explicitly Listed' };
}

/**
 * Primary ATS Evaluation Function
 */
export function evaluateAtsMatch(resumeTextRaw, jdTextRaw, fileMeta = null) {
  const startTime = performance.now();
  const resumeText = (resumeTextRaw || '').trim();
  const cleanJd = cleanJobDescription(jdTextRaw || '');

  const meta = fileMeta || {
    sourceType: 'paste',
    fileName: 'Pasted Text',
    pageCount: Math.max(1, Math.round((resumeText.split(/\s+/).length || 1) / 475)),
    isScannedOrEmpty: false,
    multiColumnDetected: false,
    hasGarbledGlyphs: /[\uFFFD\uE000-\uF8FF]/.test(resumeText),
    tablesDetected: 0,
    textBoxesDetected: 0,
    embeddedImagesDetected: 0,
    headerFooterContactTrap: false
  };

  const { requiredText, preferredText, allLines: jdLines } = splitJdPriorityZones(cleanJd);
  const { sections, detectedHeadings, bullets } = parseResumeStructure(resumeText);

  const experienceAndProjectsText = [
    ...sections.experience,
    ...sections.projects,
    ...sections.summary
  ].join('\n');

  const targetTitle = extractTargetJobTitle(cleanJd);

  // =========================================================================
  // 1. HARD SKILLS & TECHNICAL KEYWORDS (35% Weight)
  // =========================================================================
  const matchedAliasSet = new Set();
  const jdHardSkills = [];

  for (const skill of HARD_SKILL_TAXONOMY) {
    const aliasEntries = skill.aliases.map((alias) => ({
      alias,
      rx: buildTermRegex(alias)
    }));

    let jdCount = 0;
    let reqCount = 0;
    let prefCount = 0;
    const jdFormsUsed = [];

    for (const { alias, rx } of aliasEntries) {
      const c = countRegexMatches(cleanJd, rx);
      if (c > 0) {
        jdCount += c;
        jdFormsUsed.push(alias);
        matchedAliasSet.add(alias.toLowerCase());
      }
      reqCount += countRegexMatches(requiredText, rx);
      prefCount += countRegexMatches(preferredText, rx);
    }

    if (jdCount === 0) continue;

    // Also store canonical tokens so dynamic extractor doesn't duplicate sub-parts
    matchedAliasSet.add(skill.canonical.toLowerCase());

    // Check resume for exact JD form vs synonym alias
    let resumeCount = 0;
    let exactFormMatched = false;
    const resumeFormsUsed = [];

    for (const { alias, rx } of aliasEntries) {
      const rc = countRegexMatches(resumeText, rx);
      if (rc > 0) {
        resumeCount += rc;
        resumeFormsUsed.push(alias);
        if (jdFormsUsed.includes(alias)) {
          exactFormMatched = true;
        }
      }
    }

    const inExperienceContext = aliasEntries.some(
      ({ rx }) => countRegexMatches(experienceAndProjectsText, rx) > 0
    );

    const priority = reqCount > 0 ? 'required' : prefCount > 0 ? 'preferred' : 'required';
    const snippet = findContextSnippet(
      jdLines,
      aliasEntries.map((e) => e.rx)
    );

    jdHardSkills.push({
      canonical: skill.canonical,
      category: skill.category,
      priority,
      jdCount,
      resumeCount,
      matched: resumeCount > 0,
      matchType: resumeCount === 0 ? 'missing' : exactFormMatched ? 'exact' : 'synonym',
      jdFormsUsed,
      resumeFormsUsed,
      inExperienceContext,
      snippet
    });
  }

  // Augment with Dynamic Domain Terms from the JD
  const dynamicSkills = extractDynamicDomainKeywords(cleanJd, matchedAliasSet, targetTitle);
  for (const dyn of dynamicSkills) {
    const rx = buildTermRegex(dyn.aliases[0]);
    const jdCount = countRegexMatches(cleanJd, rx);
    if (jdCount === 0) continue;
    const reqCount = countRegexMatches(requiredText, rx);
    const resumeCount = countRegexMatches(resumeText, rx);
    const inExperienceContext = countRegexMatches(experienceAndProjectsText, rx) > 0;

    jdHardSkills.push({
      canonical: dyn.canonical,
      category: dyn.category,
      priority: reqCount > 0 ? 'required' : 'preferred',
      jdCount,
      resumeCount,
      matched: resumeCount > 0,
      matchType: resumeCount > 0 ? 'exact' : 'missing',
      jdFormsUsed: [dyn.canonical],
      resumeFormsUsed: resumeCount > 0 ? [dyn.canonical] : [],
      inExperienceContext,
      snippet: findContextSnippet(jdLines, [rx])
    });
  }

  // Sort: Required first, then by JD frequency
  jdHardSkills.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === 'required' ? -1 : 1;
    return b.jdCount - a.jdCount;
  });

  let totalSkillWeight = 0;
  let earnedSkillWeight = 0;
  for (const sk of jdHardSkills) {
    const w = sk.priority === 'required' ? 1.5 + Math.min(0.6, (sk.jdCount - 1) * 0.2) : 0.85;
    totalSkillWeight += w;
    if (sk.matchType === 'exact') {
      earnedSkillWeight += w * (sk.inExperienceContext || sections.experience.length === 0 ? 1.0 : 0.9);
    } else if (sk.matchType === 'synonym') {
      earnedSkillWeight += w * 0.88;
    }
  }

  const hardSkillsScore =
    totalSkillWeight > 0 ? Math.round((earnedSkillWeight / totalSkillWeight) * 100) : 75;

  // =========================================================================
  // 2. SOFT SKILLS & CORE COMPETENCIES (10% Weight)
  // =========================================================================
  const jdSoftSkills = [];
  for (const soft of SOFT_SKILLS_TAXONOMY) {
    const rxs = soft.aliases.map((a) => buildTermRegex(a));
    const jdCount = rxs.reduce((sum, rx) => sum + countRegexMatches(cleanJd, rx), 0);
    if (jdCount === 0) continue;
    const resumeCount = rxs.reduce((sum, rx) => sum + countRegexMatches(resumeText, rx), 0);

    jdSoftSkills.push({
      canonical: soft.canonical,
      jdCount,
      resumeCount,
      matched: resumeCount > 0,
      snippet: findContextSnippet(jdLines, rxs)
    });
  }

  jdSoftSkills.sort((a, b) => b.jdCount - a.jdCount);
  const softSkillsScore =
    jdSoftSkills.length > 0
      ? Math.round((jdSoftSkills.filter((s) => s.matched).length / jdSoftSkills.length) * 100)
      : 85;

  // =========================================================================
  // 3. ROLE, EXPERIENCE & SEMANTIC ALIGNMENT (15% Weight)
  // =========================================================================
  let titleMatchStatus = 'not_detected';
  let titleScore = 80;

  if (targetTitle) {
    const cleanTitle = targetTitle
      .replace(/\b(?:senior|sr\.?|junior|jr\.?|lead|principal|staff|i|ii|iii|iv|associate)\b/gi, '')
      .replace(/[^A-Za-z0-9\s/-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const exactTitleRx = buildTermRegex(targetTitle);
    const coreTitleRx = cleanTitle.length >= 4 ? buildTermRegex(cleanTitle) : null;
    const titleTokens = cleanTitle
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t));

    if (countRegexMatches(resumeText, exactTitleRx) > 0) {
      titleMatchStatus = 'exact';
      titleScore = 100;
    } else if (coreTitleRx && countRegexMatches(resumeText, coreTitleRx) > 0) {
      titleMatchStatus = 'core_match';
      titleScore = 88;
    } else if (titleTokens.length > 0) {
      const matchedTokens = titleTokens.filter((tok) =>
        new RegExp(`\\b${escapeRegex(tok)}`, 'i').test(resumeText)
      );
      const ratio = matchedTokens.length / titleTokens.length;
      if (ratio >= 0.6) {
        titleMatchStatus = 'partial';
        titleScore = 65;
      } else {
        titleMatchStatus = 'missing';
        titleScore = 25;
      }
    }
  }

  const dateAnalysis = analyzeDatesAndExperience(resumeText, sections.experience);
  const jdQuals = extractJdQualifications(cleanJd);
  const resumeDegree = detectResumeDegreeLevel(resumeText);

  let yearsScore = 100;
  let yearsStatus = 'not_specified';
  if (jdQuals.requiredYears !== null) {
    if (dateAnalysis.estimatedYears >= jdQuals.requiredYears) {
      yearsScore = 100;
      yearsStatus = 'meets';
    } else if (dateAnalysis.estimatedYears >= jdQuals.requiredYears * 0.65) {
      yearsScore = 72;
      yearsStatus = 'close';
    } else {
      yearsScore = 38;
      yearsStatus = 'gap';
    }
  }

  let degreeScore = 100;
  let degreeStatus = 'not_specified';
  if (jdQuals.requiredDegree) {
    if (resumeDegree.level >= jdQuals.requiredDegree.level) {
      degreeScore = 100;
      degreeStatus = 'meets';
    } else if (resumeDegree.level > 0) {
      degreeScore = 60;
      degreeStatus = 'partial';
    } else {
      degreeScore = 35;
      degreeStatus = 'missing';
    }
  }

  const certMatches = jdQuals.requiredCerts.map((cert) => ({
    canonical: cert.canonical,
    matched: cert.patterns.some((p) => p.test(resumeText))
  }));

  const rawCosine = computeCosineSimilarity(resumeText, cleanJd);
  // Typical well-tailored resume-to-JD TF-IDF cosine sits around 0.28–0.45
  const semanticPercent = Math.min(100, Math.round((rawCosine / 0.36) * 100));

  const roleAlignmentScore = Math.round(
    titleScore * 0.32 + yearsScore * 0.22 + degreeScore * 0.16 + semanticPercent * 0.30
  );

  // =========================================================================
  // 4. ATS PARSEABILITY & STRUCTURAL COMPLIANCE (20% Weight)
  // =========================================================================
  const parseChecks = [];
  let parsePoints = 100;

  // Contact checks
  const hasEmail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(resumeText);
  const hasPhone = /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}/.test(resumeText);
  const hasProfileLink =
    /(?:linkedin\.com\/in\/|github\.com\/|[a-z0-9-]+\.(?:io|dev|me|com)\b)/i.test(resumeText);
  const hasLocation =
    /\b(?:[A-Z][a-zA-Z.\s]{2,22},\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|Remote|USA|UK|Canada))\b/.test(
      resumeText.slice(0, 600)
    ) || /\bRemote\b/i.test(resumeText.slice(0, 350));

  if (hasEmail && hasPhone) {
    parseChecks.push({
      id: 'contact-core',
      status: 'pass',
      label: 'Email & Phone Extractable',
      detail: 'Direct contact fields were parsed cleanly in plain text.'
    });
  } else {
    parsePoints -= (!hasEmail ? 14 : 0) + (!hasPhone ? 10 : 0);
    parseChecks.push({
      id: 'contact-core',
      status: 'fail',
      label: 'Missing Contact Information',
      detail: `ATS parser could not find ${!hasEmail && !hasPhone ? 'an email address or phone number' : !hasEmail ? 'an email address' : 'a phone number'}.`
    });
  }

  if (hasProfileLink && hasLocation) {
    parseChecks.push({
      id: 'contact-links',
      status: 'pass',
      label: 'Location & Profile URL Present',
      detail: 'City/State (or Remote) and LinkedIn/GitHub/Portfolio URL detected.'
    });
  } else {
    parsePoints -= (!hasProfileLink ? 4 : 0) + (!hasLocation ? 4 : 0);
    parseChecks.push({
      id: 'contact-links',
      status: 'warn',
      label: 'Header Metadata Incomplete',
      detail: `Consider adding ${!hasLocation && !hasProfileLink ? 'City, State and a LinkedIn/Portfolio link' : !hasLocation ? 'City, State (many recruiters filter by location radius)' : 'your LinkedIn, GitHub, or Portfolio URL'}.`
    });
  }

  // File & Layout Integrity checks
  if (meta.isScannedOrEmpty) {
    parsePoints -= 45;
    parseChecks.push({
      id: 'text-layer',
      status: 'fail',
      label: 'Scanned / Image-Only Document',
      detail: 'Minimal selectable text extracted. Export directly from Word, Google Docs, or LaTeX as a text-based PDF/DOCX.'
    });
  } else if (meta.headerFooterContactTrap) {
    parsePoints -= 18;
    parseChecks.push({
      id: 'header-trap',
      status: 'fail',
      label: 'Contact Info Inside Word Header/Footer',
      detail: 'Email or phone lives inside a DOCX page header/footer. Legacy ATS parsers skip OOXML headers—move contact details into the main document body.'
    });
  } else if (meta.textBoxesDetected > 0) {
    parsePoints -= 16;
    parseChecks.push({
      id: 'docx-textboxes',
      status: 'fail',
      label: `${meta.textBoxesDetected} Floating Word Text Box(es) Detected`,
      detail: 'Text inside floating Word text boxes (<w:txbxContent>) is ignored or scrambled by Taleo and older Workday parsers.'
    });
  } else if (meta.multiColumnDetected || meta.tablesDetected > 0) {
    parsePoints -= 12;
    parseChecks.push({
      id: 'layout-columns',
      status: 'warn',
      label: meta.tablesDetected > 0 ? `Table Layout Detected (${meta.tablesDetected} table${meta.tablesDetected > 1 ? 's' : ''})` : 'Multi-Column Layout Detected',
      detail: 'Multi-column or table-based templates can merge adjacent columns into garbled lines in strict ATS parsers. Single-column top-to-bottom layout is safest.'
    });
  } else {
    parseChecks.push({
      id: 'layout-clean',
      status: 'pass',
      label: 'Single-Column Linear Reading Order',
      detail: meta.sourceType === 'paste'
        ? 'Plain text structure reads cleanly top-to-bottom (upload PDF/DOCX to also inspect binary layout geometry).'
        : `Clean ${meta.sourceType.toUpperCase()} text stream with no multi-column collisions, floating text boxes, or header traps.`
    });
  }

  if (meta.hasGarbledGlyphs) {
    parsePoints -= 10;
    parseChecks.push({
      id: 'encoding',
      status: 'warn',
      label: 'Private-Use Icon Fonts or Garbled Ligatures',
      detail: 'Unmapped Unicode icon glyphs detected (common in Canva/icon-font templates). Replace decorative contact icons with standard text labels.'
    });
  }

  // Standard Section Headings check
  const coreSections = ['experience', 'education', 'skills'];
  const missingCoreSections = coreSections.filter((s) => !detectedHeadings[s]);
  if (missingCoreSections.length === 0) {
    parseChecks.push({
      id: 'sections',
      status: 'pass',
      label: 'Standard ATS Section Headings',
      detail: `Recognized standard headers: ${Object.values(detectedHeadings).join(', ')}.`
    });
  } else {
    parsePoints -= missingCoreSections.length * 8;
    parseChecks.push({
      id: 'sections',
      status: missingCoreSections.length >= 2 ? 'fail' : 'warn',
      label: `Missing Standard Heading: ${missingCoreSections.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(', ')}`,
      detail: 'Use conventional standalone headings ("Experience", "Education", "Skills", "Summary") so ATS parsers map fields into the right database buckets.'
    });
  }

  // Date Formatting check
  if (dateAnalysis.rangeCount > 0 && dateAnalysis.isConsistentFormat) {
    parseChecks.push({
      id: 'dates',
      status: 'pass',
      label: 'Machine-Parsable Employment Dates',
      detail: `${dateAnalysis.rangeCount} consistent Month/Year ranges parsed (~${dateAnalysis.estimatedYears} yrs total timeline).`
    });
  } else if (dateAnalysis.hasYearOnlyDates) {
    parsePoints -= 7;
    parseChecks.push({
      id: 'dates',
      status: 'warn',
      label: 'Year-Only Employment Dates (Missing Months)',
      detail: 'Include months (e.g., "May 2023 – Present") so Workday/iCIMS calculate exact tenure duration accurately.'
    });
  } else if (dateAnalysis.rangeCount === 0) {
    parsePoints -= 10;
    parseChecks.push({
      id: 'dates',
      status: 'warn',
      label: 'No Standard Date Ranges Detected',
      detail: 'Format role dates consistently as "Jan 2023 – Present" or "01/2023 – 05/2025".'
    });
  } else {
    parsePoints -= 5;
    parseChecks.push({
      id: 'dates',
      status: 'warn',
      label: 'Mixed Date Styles Across Roles',
      detail: 'Stick to one date format (e.g., "Jan 2023 – May 2025") rather than mixing slashes and spelled-out months.'
    });
  }

  // Word count / length check
  const wordCount = resumeText ? resumeText.split(/\s+/).filter(Boolean).length : 0;
  if (wordCount >= 325 && wordCount <= 920) {
    parseChecks.push({
      id: 'length',
      status: 'pass',
      label: `Optimal Resume Length (${wordCount} words)`,
      detail: 'Sits squarely inside the 350–900 word sweet spot for 1–2 page ATS submissions.'
    });
  } else if (wordCount < 325) {
    parsePoints -= 10;
    parseChecks.push({
      id: 'length',
      status: 'warn',
      label: `Low Word Count (${wordCount} words)`,
      detail: 'Resumes under 325 words often lack enough contextual keyword density and achievement evidence.'
    });
  } else {
    parsePoints -= 6;
    parseChecks.push({
      id: 'length',
      status: 'warn',
      label: `Long Resume (${wordCount} words)`,
      detail: 'Aim for 400–850 words (1–2 pages) unless submitting an academic/federal CV.'
    });
  }

  const parseabilityScore = Math.max(5, Math.min(100, Math.round(parsePoints)));

  // =========================================================================
  // 5. MEASURABLE IMPACT & RECRUITER READABILITY (20% Weight)
  // =========================================================================
  const metricRx =
    /(?:\b\d+(?:\.\d+)?%|\$\s?\d+(?:[.,]\d+)?[KMBkmb]?|\b\d+(?:\.\d+)?x\b|\b\d{1,3}(?:,\d{3})+\+?|\b\d+\+?\s*(?:ms|seconds|mins|minutes|hours|days|weeks|users|clients|customers|endpoints|servers|devices|engineers|analysts|tickets|alerts|incidents|pipelines|projects|datasets|models|requests|transactions|RPS|TB|GB)\b)/i;

  const bulletAudits = bullets.map((b) => {
    const words = b.split(/\s+/).filter(Boolean);
    const firstWord = (words[0] || '').toLowerCase().replace(/[^a-z-]/g, '');
    const hasMetric = metricRx.test(b);
    const hasWeakOpener = WEAK_BULLET_OPENERS.some((pat) => pat.test(b));
    const hasStrongVerb = !hasWeakOpener && STRONG_ACTION_VERBS.has(firstWord);
    const wordLen = words.length;

    return {
      text: b,
      wordLen,
      firstWord,
      hasMetric,
      hasWeakOpener,
      hasStrongVerb,
      isTooLong: wordLen > 36,
      isTooShort: wordLen < 8
    };
  });

  const totalBullets = bulletAudits.length;
  const quantifiedCount = bulletAudits.filter((b) => b.hasMetric).length;
  const strongVerbCount = bulletAudits.filter((b) => b.hasStrongVerb).length;
  const weakOpenerBullets = bulletAudits.filter((b) => b.hasWeakOpener);
  const unquantifiedBullets = bulletAudits.filter((b) => !b.hasMetric);
  const longBullets = bulletAudits.filter((b) => b.isTooLong);

  const quantifiedRate = totalBullets > 0 ? quantifiedCount / totalBullets : 0;
  const strongVerbRate = totalBullets > 0 ? strongVerbCount / totalBullets : 0;

  // First-person pronouns check ("I", "my", "me")
  const pronounCount = countRegexMatches(resumeText, /\b(?:I|my|me|myself)\b/g);

  // Cliché buzzwords check
  const clichesFound = CLICHE_BUZZWORDS.filter((phrase) =>
    buildTermRegex(phrase).test(resumeText)
  );

  // Keyword stuffing check (any matched hard skill repeated >= 8 times)
  const stuffedKeywords = jdHardSkills
    .filter((sk) => sk.resumeCount >= 8)
    .map((sk) => `${sk.canonical} (${sk.resumeCount}x)`);

  // Target: >= 45% quantified bullets = 100% on quantification sub-metric
  const quantScore =
    totalBullets === 0 ? 20 : Math.min(100, Math.round((quantifiedRate / 0.45) * 100));
  // Target: >= 75% strong action verbs = 100% on verb sub-metric
  const verbScore =
    totalBullets === 0
      ? 25
      : Math.max(
          0,
          Math.min(100, Math.round((strongVerbRate / 0.75) * 100) - weakOpenerBullets.length * 8)
        );

  let hygieneScore = 100;
  if (totalBullets < 4) hygieneScore -= 30;
  if (pronounCount > 0) hygieneScore -= Math.min(20, pronounCount * 6);
  if (clichesFound.length > 0) hygieneScore -= Math.min(20, clichesFound.length * 6);
  if (stuffedKeywords.length > 0) hygieneScore -= stuffedKeywords.length * 10;
  if (longBullets.length > 0) hygieneScore -= Math.min(15, longBullets.length * 5);
  hygieneScore = Math.max(10, hygieneScore);

  const impactScore = Math.round(quantScore * 0.45 + verbScore * 0.32 + hygieneScore * 0.23);

  // =========================================================================
  // OVERALL WEIGHTED ATS SCORE & PLATFORM SIMULATIONS
  // =========================================================================
  const overallScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        hardSkillsScore * 0.35 +
          roleAlignmentScore * 0.15 +
          softSkillsScore * 0.10 +
          parseabilityScore * 0.20 +
          impactScore * 0.20
      )
    )
  );

  // Simulate how 3 major ATS parser generations view this submission
  const exactSkillRatio =
    jdHardSkills.length > 0
      ? jdHardSkills.filter((s) => s.matchType === 'exact').length / jdHardSkills.length
      : 0.75;

  const legacyStrictScore = Math.max(
    5,
    Math.min(
      100,
      Math.round(
        exactSkillRatio * 100 * 0.48 +
          parseabilityScore * 0.37 +
          titleScore * 0.15 -
          (meta.multiColumnDetected || meta.tablesDetected > 0 ? 10 : 0) -
          (meta.headerFooterContactTrap ? 12 : 0)
      )
    )
  );

  const enterpriseWorkdayScore = Math.max(
    5,
    Math.min(
      100,
      Math.round(
        hardSkillsScore * 0.40 +
          parseabilityScore * 0.28 +
          roleAlignmentScore * 0.20 +
          softSkillsScore * 0.12
      )
    )
  );

  const modernGreenhouseScore = Math.max(
    5,
    Math.min(
      100,
      Math.round(
        hardSkillsScore * 0.34 +
          impactScore * 0.26 +
          roleAlignmentScore * 0.22 +
          parseabilityScore * 0.18
      )
    )
  );

  // =========================================================================
  // PRIORITIZED ACTIONABLE RECOMMENDATIONS (WITH ESTIMATED POINT GAINS)
  // =========================================================================
  const missingRequired = jdHardSkills.filter((s) => !s.matched && s.priority === 'required');
  const missingPreferred = jdHardSkills.filter((s) => !s.matched && s.priority === 'preferred');
  const synonymOnly = jdHardSkills.filter((s) => s.matchType === 'synonym');

  const recommendations = [];

  if (missingRequired.length > 0) {
    const topMissing = missingRequired.slice(0, 5).map((s) => s.canonical);
    const potentialGain = Math.min(
      22,
      Math.max(3, Math.round(((100 - hardSkillsScore) * 0.35) * 0.75))
    );
    recommendations.push({
      priority: 'high',
      gain: `+${potentialGain} pts`,
      category: 'Hard Skills',
      title: `Integrate ${missingRequired.length} missing required skill${missingRequired.length > 1 ? 's' : ''}`,
      action: `Weave ${topMissing.join(', ')} naturally into your Skills section and at least one relevant Experience/Project bullet if you have hands-on experience.`
    });
  }

  if (synonymOnly.length > 0) {
    recommendations.push({
      priority: 'medium',
      gain: '+2 to +4 pts',
      category: 'Exact Phrasing',
      title: `Mirror exact job-posting terminology for ${synonymOnly.length} synonym match${synonymOnly.length > 1 ? 'es' : ''}`,
      action: `You listed ${synonymOnly
        .slice(0, 3)
        .map((s) => `"${s.resumeFormsUsed[0]}" (JD uses "${s.jdFormsUsed[0]}")`)
        .join(', ')}. Include both the full term and acronym so legacy exact-string filters match.`
    });
  }

  if (targetTitle && (titleMatchStatus === 'missing' || titleMatchStatus === 'partial')) {
    recommendations.push({
      priority: 'high',
      gain: '+4 pts',
      category: 'Role Alignment',
      title: `Add target job title "${targetTitle}" to your headline or summary`,
      action: `Recruiters frequently search their ATS by exact role title. Add "${targetTitle}" right beneath your name or in the opening line of your Professional Summary.`
    });
  }

  for (const check of parseChecks) {
    if (check.status === 'fail') {
      recommendations.push({
        priority: 'high',
        gain: '+4 to +7 pts',
        category: 'ATS Parseability',
        title: check.label,
        action: check.detail
      });
    }
  }

  if (quantifiedRate < 0.42 && totalBullets > 0) {
    const needed = Math.max(1, Math.ceil(totalBullets * 0.45) - quantifiedCount);
    recommendations.push({
      priority: 'medium',
      gain: '+4 to +6 pts',
      category: 'Measurable Impact',
      title: `Quantify ${needed} more experience bullet${needed > 1 ? 's' : ''} (${Math.round(quantifiedRate * 100)}% currently quantified)`,
      action: 'Add concrete numbers—percentages, latency/time saved, volume processed, team size, or revenue/cost impact—to reach the 45%+ benchmark.'
    });
  }

  if (weakOpenerBullets.length > 0) {
    recommendations.push({
      priority: 'medium',
      gain: '+3 pts',
      category: 'Bullet Mechanics',
      title: `Replace ${weakOpenerBullets.length} passive bullet opener${weakOpenerBullets.length > 1 ? 's' : ''}`,
      action: `Swap phrases like "${weakOpenerBullets[0].text.split(/\s+/).slice(0, 3).join(' ')}..." with decisive action verbs such as Engineered, Automated, Hardened, or Spearheaded.`
    });
  }

  if (pronounCount > 0 || clichesFound.length > 0 || stuffedKeywords.length > 0) {
    const parts = [];
    if (pronounCount > 0) parts.push(`remove ${pronounCount} first-person pronoun(s) (I/my/me)`);
    if (clichesFound.length > 0) parts.push(`cut filler buzzwords (${clichesFound.slice(0, 3).join(', ')})`);
    if (stuffedKeywords.length > 0) parts.push(`dial back over-repeated terms (${stuffedKeywords.join(', ')})`);
    recommendations.push({
      priority: 'low',
      gain: '+2 pts',
      category: 'Recruiter Hygiene',
      title: 'Tighten resume tone and avoid keyword stuffing',
      action: `Capitalize on crisp ATS style: ${parts.join('; ')}.`
    });
  }

  if (missingPreferred.length > 0) {
    recommendations.push({
      priority: 'low',
      gain: '+2 to +3 pts',
      category: 'Bonus Keywords',
      title: `Consider adding ${missingPreferred.length} preferred/bonus skill${missingPreferred.length > 1 ? 's' : ''}`,
      action: `Nice-to-have skills mentioned in the posting: ${missingPreferred.slice(0, 5).map((s) => s.canonical).join(', ')}.`
    });
  }

  let verdictTier = {
    band: 'needs-work',
    label: 'High Filter Risk',
    summary: 'Likely to rank below the recruiter review cutoff without targeted keyword and structural edits.'
  };
  if (overallScore >= 80) {
    verdictTier = {
      band: 'excellent',
      label: 'Strong Interview Contender',
      summary: 'Exceeds typical 75%+ ATS match thresholds with clean parseability and strong keyword coverage.'
    };
  } else if (overallScore >= 65) {
    verdictTier = {
      band: 'competitive',
      label: 'Competitive — Tailor to Break 80%',
      summary: 'Solid foundation, though adding a few missing required keywords and metrics will push you into the top recruiter tier.'
    };
  } else if (overallScore >= 50) {
    verdictTier = {
      band: 'moderate',
      label: 'Partial Match — Tailoring Needed',
      summary: 'Core background partially overlaps, but key required terms or structural checks are holding back your ranking.'
    };
  }

  return {
    computedInMs: Math.max(1, Math.round(performance.now() - startTime)),
    overallScore,
    verdictTier,
    targetTitle: targetTitle || 'Target Role',
    fileMeta: meta,
    wordCount,
    pillars: {
      hardSkills: {
        score: hardSkillsScore,
        weight: 35,
        label: 'Hard Skills & Keywords',
        matchedCount: jdHardSkills.filter((s) => s.matched).length,
        totalCount: jdHardSkills.length
      },
      parseability: {
        score: parseabilityScore,
        weight: 20,
        label: 'ATS Parseability & Structure',
        passCount: parseChecks.filter((c) => c.status === 'pass').length,
        totalCount: parseChecks.length
      },
      impact: {
        score: impactScore,
        weight: 20,
        label: 'Measurable Impact & Style',
        quantifiedCount,
        totalBullets
      },
      roleAlignment: {
        score: roleAlignmentScore,
        weight: 15,
        label: 'Role & Qualification Fit',
        titleMatchStatus,
        semanticPercent
      },
      softSkills: {
        score: softSkillsScore,
        weight: 10,
        label: 'Soft Skills & Competencies',
        matchedCount: jdSoftSkills.filter((s) => s.matched).length,
        totalCount: jdSoftSkills.length
      }
    },
    platforms: [
      {
        name: 'Taleo / Legacy Strict ATS',
        score: legacyStrictScore,
        note: 'Exact string matching, strict single-column & plain section parsing'
      },
      {
        name: 'Workday / iCIMS Enterprise',
        score: enterpriseWorkdayScore,
        note: 'Structured field extraction, tenure math, required qualification gates'
      },
      {
        name: 'Greenhouse / Lever Modern',
        score: modernGreenhouseScore,
        note: 'Synonym normalization, contextual relevance, and impact-oriented review'
      }
    ],
    keywords: {
      hard: jdHardSkills,
      soft: jdSoftSkills,
      missingRequired,
      missingPreferred,
      synonymOnly
    },
    qualifications: {
      targetTitle,
      titleMatchStatus,
      requiredYears: jdQuals.requiredYears,
      estimatedResumeYears: dateAnalysis.estimatedYears,
      yearsStatus,
      requiredDegree: jdQuals.requiredDegree,
      resumeDegree,
      degreeStatus,
      certMatches,
      semanticPercent
    },
    parseability: {
      checks: parseChecks,
      detectedHeadings,
      dateAnalysis,
      contact: { hasEmail, hasPhone, hasProfileLink, hasLocation }
    },
    impact: {
      totalBullets,
      quantifiedCount,
      quantifiedRate: Math.round(quantifiedRate * 100),
      strongVerbCount,
      strongVerbRate: Math.round(strongVerbRate * 100),
      weakOpenerBullets,
      unquantifiedBullets,
      longBullets,
      pronounCount,
      clichesFound,
      stuffedKeywords
    },
    recommendations
  };
}
