/**
 * Core Client-Side ATS Scoring, Vendor Simulation & Structured Profile Engine
 * Evaluates Resume vs. Job Posting across 5 industry-standard ATS pillars:
 * 1. Hard Skills & Keyword Alignment (35%)
 * 2. ATS Parseability & Section Compliance (20%)
 * 3. Measurable Impact & Recruiter Readability (20%)
 * 4. Role, Experience & Semantic Fit (15%)
 * 5. Soft Skills & Core Competencies (10%)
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

export function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Boundary-safe term matcher that handles punctuation tokens like C++, C#, .NET, Node.js, CI/CD
 */
export function buildTermRegex(term) {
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
      /^(?:#+\s*)?(?:preferred|nice[\s-]to[\s-]have|bonus|desired|pluses|optional|what sets you apart|additional qualifications)\b/i.test(t) &&
      t.length < 80
    ) {
      currentZone = 'preferred';
      continue;
    }
    if (
      /^(?:#+\s*)?(?:required|requirements|minimum qualifications|basic qualifications|must[\s-]have|what you['’]ll bring|what we['’]re looking for|responsibilities|what you will do|key qualifications|core skills)\b/i.test(
        t
      ) &&
      t.length < 85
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
    if (
      regexList.some((rx) => {
        rx.lastIndex = 0;
        return rx.test(line);
      })
    ) {
      const cleaned = line.replace(/^[-•*▪‣◦\d.)\s]+/, '').trim();
      return cleaned.length > 145 ? `${cleaned.slice(0, 142)}...` : cleaned;
    }
  }
  return '';
}

/**
 * Dynamic extractor for niche / specialized technical frameworks, libraries, protocols,
 * and standards present in the JD that aren't in the curated static dictionary.
 */
function extractDynamicDomainKeywords(cleanJd, alreadyMatchedAliases, targetTitle = '') {
  const dynamicTerms = new Map();

  const coveredTokens = new Set();
  for (const alias of alreadyMatchedAliases) {
    coveredTokens.add(alias.toLowerCase());
    for (const part of alias.toLowerCase().split(/[^a-z0-9+#.]+/)) {
      if (part.length >= 2) coveredTokens.add(part);
    }
  }
  for (const part of (targetTitle || '').toLowerCase().split(/[^a-z0-9+#]+/)) {
    if (part.length >= 2) coveredTokens.add(part);
  }

  for (const cert of CERTIFICATIONS_LIST) {
    if (cert.patterns.some((p) => p.test(cleanJd))) {
      for (const part of cert.canonical.toLowerCase().split(/[^a-z0-9+#]+/)) {
        if (part.length >= 2) coveredTokens.add(part);
      }
    }
  }

  const ignoredAcronyms = new Set([
    'THE', 'AND', 'FOR', 'WITH', 'YOU', 'OUR', 'ARE', 'THIS', 'THAT', 'FROM', 'WILL', 'HAVE',
    'YOUR', 'WORK', 'TEAM', 'ROLE', 'MUST', 'PLUS', 'FULL', 'TIME', 'PART', 'YEAR', 'DAYS',
    'EEO', 'USA', 'USD', 'PTO', 'FAQ', 'LLC', 'INC', 'CORP', 'CEO', 'CTO', 'CFO', 'CISO', 'VP', 'HR',
    'BA', 'BS', 'MS', 'MA', 'MBA', 'PHD', 'II', 'III', 'IV', 'IT', 'QA', 'PR', 'EST', 'PST', 'UTC',
    'HYBRID', 'REMOTE', 'ONSITE', 'OVERVIEW', 'SUMMARY', 'ABOUT'
  ]);

  const genericRoleWords = new Set([
    'analyst', 'engineer', 'engineering', 'developer', 'development', 'manager', 'management',
    'specialist', 'director', 'coordinator', 'architect', 'consultant', 'associate', 'senior',
    'junior', 'principal', 'staff', 'lead', 'operations', 'product', 'business', 'technical',
    'software', 'systems', 'system', 'enterprise', 'corporate', 'solutions', 'services', 'hybrid',
    'qualifications', 'responsibilities', 'overview', 'summary', 'location', 'title', 'department',
    'computer', 'science', 'information', 'technology', 'security', 'cybersecurity', 'cyber', 'defense',
    'analytics', 'intelligence', 'quantitative', 'statistics', 'economics', 'mathematics', 'minimum',
    'preferred', 'required', 'experience', 'proficient', 'proficiency', 'familiarity', 'working',
    'hands', 'bachelor', 'master', 'doctorate', 'university', 'college', 'platform', 'platforms',
    'infrastructure', 'environment', 'environments', 'application', 'applications', 'modern',
    'scalable', 'reliable', 'proactive', 'seeking', 'join', 'group', 'company', 'customer',
    'denver', 'seattle', 'austin', 'boston', 'chicago', 'atlanta', 'new', 'york', 'san', 'francisco'
  ]);

  const registerCandidate = (rawTerm, scoreBoost = 1, category = 'Technical Tool') => {
    const norm = rawTerm.replace(/^[,.;:()[\]\s]+|[,.;:()[\]\s]+$/g, '').trim();
    const lower = norm.toLowerCase();
    if (norm.length < 3 || norm.length > 32) return;
    if (ignoredAcronyms.has(norm.toUpperCase())) return;
    if (STOPWORDS.has(lower) || coveredTokens.has(lower) || genericRoleWords.has(lower)) return;
    if (/^(?:https?|www|\d+|pdf|docx|txt)$/i.test(norm)) return;

    const subParts = lower.split(/[^a-z0-9+#.]+/).filter((p) => p.length >= 2);
    if (subParts.length > 0 && subParts.every((p) => coveredTokens.has(p) || genericRoleWords.has(p))) {
      return;
    }

    const existing = dynamicTerms.get(lower) || {
      term: norm,
      score: 0,
      category
    };
    existing.score += scoreBoost;
    dynamicTerms.set(lower, existing);
  };

  // 1. Unmistakable technical morphology (CamelCase, interior capitals, dotted frameworks, technical specs)
  //    Examples: SolidWorks, CrowdSec, ClickUp, eBPF, Tailscale-style specs, Chart.js, Hono.js, ISO-27005, RFC 8446
  const camelAndMixedMatches =
    cleanJd.match(/\b(?:[a-z][A-Z][A-Za-z0-9+.#-]*|[A-Z][a-z]+[A-Z][A-Za-z0-9+.#-]*)\b/g) || [];
  for (const m of camelAndMixedMatches) {
    registerCandidate(m, 2, 'Framework / Tool');
  }

  const dottedFrameworkMatches =
    cleanJd.match(/\b[A-Za-z][A-Za-z0-9-]{1,20}\.(?:js|ts|py|rs|io|ai|sh|css|net)\b/g) || [];
  for (const m of dottedFrameworkMatches) {
    if (!/\b(?:github|linkedin|gitlab|bitbucket)\./i.test(m)) {
      registerCandidate(m, 2, 'Framework / Library');
      coveredTokens.add(m.split('.')[0].toLowerCase());
    }
  }

  // 2. Uppercase technical acronyms & hyphenated standards (e.g., SCADA, FHIR, HL7, VHDL, ANSYS, SASE, ZTNA)
  const acronymMatches =
    cleanJd.match(/\b[A-Z]{2,6}(?:[-/][A-Z0-9]{1,5})?\b/g) || [];
  for (const raw of acronymMatches) {
    registerCandidate(raw, 1, 'Domain Standard');
  }

  // 3. Single-mention Proper-Noun Tools inside explicit requirement & parenthetical tool clauses
  //    e.g., "Experience with Keycloak, Temporal, or Backstage", "(e.g., Osquery, Falco, Cilium)"
  const clauseRegex =
    /(?:experience\s+(?:with|in|using)|proficiency\s+(?:with|in)|proficient\s+in|familiarity\s+with|working\s+knowledge\s+of|hands-on\s+with|tools?\s+(?:such\s+as|like)|e\.g\.?,?|including)\s+([^.;\n]{3,95})/gi;
  let cm;
  while ((cm = clauseRegex.exec(cleanJd)) !== null) {
    const clause = cm[1];
    // Extract capitalized proper-noun tokens (1 or 2 words, e.g. "Keycloak", "Falco", "Apache NiFi")
    const properTokens =
      clause.match(/\b[A-Z][A-Za-z0-9+#.-]{2,22}(?:\s+[A-Z][A-Za-z0-9+#.-]{1,18})?\b/g) || [];
    for (const tok of properTokens) {
      const parts = tok.split(/\s+/);
      if (parts.some((p) => STOPWORDS.has(p.toLowerCase()) || genericRoleWords.has(p.toLowerCase()))) {
        continue;
      }
      registerCandidate(tok, 2, 'Technical Tool');
    }
  }

  // 4. Repeated domain noun-bigrams (>= 2 occurrences)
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

  const rankedDynamic = [...dynamicTerms.entries()]
    .filter(([, info]) => info.score >= 2)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 8);

  for (const [lower, info] of rankedDynamic) {
    results.push({
      canonical: info.term,
      category: info.category,
      aliases: [lower]
    });
    coveredTokens.add(lower);
  }

  const sortedBigrams = [...bigramCounts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  for (const [bg] of sortedBigrams) {
    const [p1, p2] = bg.split(' ');
    if (coveredTokens.has(p1) || coveredTokens.has(p2)) continue;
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
    const a = resFreq.has(term) ? 1 + Math.log(resFreq.get(term)) : 0;
    const b = jdFreq.has(term) ? 1 + Math.log(jdFreq.get(term)) : 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export const SECTION_HEADING_PATTERNS = {
  summary: /^(?:professional\s+summary|executive\s+summary|technical\s+summary|summary|profile|objective|career\s+objective|about\s+me)\s*:?$/i,
  experience: /^(?:work\s+experience|professional\s+experience|experience|employment\s+history|career\s+history|relevant\s+experience|work\s+history|industry\s+experience)\s*:?$/i,
  education: /^(?:education|academic\s+background|academics|education\s*&\s*training)\s*:?$/i,
  skills: /^(?:technical\s+skills|core\s+competencies|skills|skills\s*&\s*technologies|technologies|tools|tools\s*&\s*technologies|areas\s+of\s+expertise|skills\s*&\s*certifications)\s*:?$/i,
  projects: /^(?:projects|technical\s+projects|selected\s+projects|personal\s+projects|academic\s+projects|key\s+projects|engineering\s+projects)\s*:?$/i,
  certifications: /^(?:certifications|licenses\s*&\s*certifications|certifications\s*&\s*training|credentials|security\s+clearances?\s*&\s*certifications)\s*:?$/i
};

/**
 * Segment resume into recognized ATS sections and extract individual bullet lines.
 */
export function parseResumeStructure(resumeText) {
  const lines = (resumeText || '').split(/\r?\n/);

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
  const unmappedHeadings = [];
  let currentSection = 'header';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const cleanHeadingCandidate = trimmed.replace(/^[-—–=_#*|\s]+|[-—–=_#*|\s:]+$/g, '').trim();
    let matchedSection = null;

    if (cleanHeadingCandidate.length >= 3 && cleanHeadingCandidate.length <= 48) {
      for (const [secKey, pat] of Object.entries(SECTION_HEADING_PATTERNS)) {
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
      if (/skills\s*&\s*certifications/i.test(cleanHeadingCandidate)) {
        detectedHeadings.certifications = cleanHeadingCandidate;
      }
      continue;
    }

    // Detect likely custom all-caps section headings that standard ATS dictionaries don't map
    if (
      currentSection !== 'header' &&
      cleanHeadingCandidate.length >= 4 &&
      cleanHeadingCandidate.length <= 34 &&
      /^[A-Z][A-Z\s&/]+$/.test(cleanHeadingCandidate) &&
      !/\b(?:19|20)\d{2}\b/.test(cleanHeadingCandidate) &&
      !cleanHeadingCandidate.includes('|')
    ) {
      unmappedHeadings.push(cleanHeadingCandidate);
      currentSection = 'other';
      continue;
    }

    sections[currentSection].push(trimmed);
  }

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
      bullets.push(line);
    }
  }

  if (bullets.length === 0) {
    for (const rawLine of lines) {
      const m = rawLine.trim().match(explicitBulletRegex);
      if (m && m[1].trim().length > 15) {
        bullets.push(m[1].trim());
      }
    }
  }

  return { sections, detectedHeadings, unmappedHeadings, bullets };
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

  for (const line of lines.slice(0, 12)) {
    const explicit = line.match(/^(?:job\s+title|position|role|title)\s*:\s*(.+)$/i);
    if (explicit && explicit[1].trim().length <= 70) {
      return explicit[1].trim().replace(/\s*[-|–—(]\s*(?:remote|hybrid|onsite|on-site).*$/i, '').trim();
    }
  }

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

const MONTH_INDEX_MAP = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Parse single line or block for an employment date span
 */
export function parseDateRangeFromLine(line, currentMonths) {
  const monthRangeRx =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+((?:19|20)\d{2})\s*(?:[-–—]|to)\s*(?:(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+((?:19|20)\d{2})|(Present|Current|Now))\b/i;

  const slashRangeRx =
    /\b(0?[1-9]|1[0-2])\/((?:19|20)\d{2})\s*(?:[-–—]|to)\s*(?:(0?[1-9]|1[0-2])\/((?:19|20)\d{2})|(Present|Current|Now))\b/i;

  const yearOnlyRangeRx =
    /(?<![/\w])((?:19|20)\d{2})\s*(?:[-–—]|to)\s*((?:19|20)\d{2}|Present|Current|Now)(?![/\w])/i;

  let m = line.match(monthRangeRx);
  if (m) {
    const start = parseInt(m[2], 10) * 12 + (MONTH_INDEX_MAP[m[1].toLowerCase()] ?? 0);
    const isCurrent = Boolean(m[5]);
    const end = isCurrent
      ? currentMonths
      : parseInt(m[4], 10) * 12 + (MONTH_INDEX_MAP[m[3].toLowerCase()] ?? 0);
    return {
      raw: m[0],
      style: 'month-year',
      start: Math.min(start, currentMonths),
      end: Math.min(Math.max(start, end), currentMonths),
      isCurrent
    };
  }

  m = line.match(slashRangeRx);
  if (m) {
    const start = parseInt(m[2], 10) * 12 + (parseInt(m[1], 10) - 1);
    const isCurrent = Boolean(m[5]);
    const end = isCurrent
      ? currentMonths
      : parseInt(m[4], 10) * 12 + (parseInt(m[3], 10) - 1);
    return {
      raw: m[0],
      style: 'numeric-slash',
      start: Math.min(start, currentMonths),
      end: Math.min(Math.max(start, end), currentMonths),
      isCurrent
    };
  }

  m = line.match(yearOnlyRangeRx);
  if (m) {
    const start = parseInt(m[1], 10) * 12;
    const isCurrent = /present|current|now/i.test(m[2]);
    const end = isCurrent ? currentMonths : parseInt(m[2], 10) * 12 + 6;
    return {
      raw: m[0],
      style: 'year-only',
      start: Math.min(start, currentMonths),
      end: Math.min(Math.max(start, end), currentMonths),
      isCurrent
    };
  }

  return null;
}

function formatDurationMonths(monthsCount) {
  const m = Math.max(1, monthsCount);
  const yrs = Math.floor(m / 12);
  const rem = m % 12;
  if (yrs > 0 && rem > 0) return `${yrs} yr${yrs > 1 ? 's' : ''} ${rem} mo${rem > 1 ? 's' : ''}`;
  if (yrs > 0) return `${yrs} yr${yrs > 1 ? 's' : ''}`;
  return `${rem} mo${rem > 1 ? 's' : ''}`;
}

function formatMonthIndex(idx) {
  const yr = Math.floor(idx / 12);
  const mo = idx % 12;
  return `${MONTH_NAMES_SHORT[mo]} ${yr}`;
}

/**
 * Parse employment date ranges in resume to estimate years of experience and date consistency
 */
function analyzeDatesAndExperience(resumeText, experienceLines) {
  const now = new Date();
  const currentMonths = now.getFullYear() * 12 + now.getMonth();
  const linesToScan = experienceLines.length >= 2 ? experienceLines : resumeText.split(/\r?\n/);

  const intervals = [];
  const stylesUsed = new Set();

  for (const line of linesToScan) {
    const parsed = parseDateRangeFromLine(line, currentMonths);
    if (parsed && parsed.end >= parsed.start) {
      stylesUsed.add(parsed.style);
      intervals.push([parsed.start, parsed.end]);
    }
  }

  const nonYearStyles = [...stylesUsed].filter((s) => s !== 'year-only');
  const hasMixedPrecision = stylesUsed.has('year-only') && nonYearStyles.length > 0;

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

  const explicitResYears = resumeText.match(/\b(\d{1,2})\+?\s*years?\s+of\s+(?:\w+\s+){0,2}experience\b/i);
  if (explicitResYears) {
    estimatedYears = Math.max(estimatedYears, parseInt(explicitResYears[1], 10));
  }

  return {
    rangeCount: intervals.length,
    stylesUsed: [...stylesUsed],
    isConsistentFormat: stylesUsed.size === 1 && !stylesUsed.has('year-only') && !hasMixedPrecision,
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
    requiredDegree = { level: 3, label: 'Doctorate / Ph.D.' };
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
 * Construct the simulated enterprise ATS database ingestion record ("What the ATS Sees")
 */
function buildStructuredAtsProfile({
  resumeText,
  meta,
  sections,
  detectedHeadings,
  unmappedHeadings,
  jdHardSkills,
  metricRx
}) {
  const now = new Date();
  const currentMonths = now.getFullYear() * 12 + now.getMonth();

  // 1. Candidate Identity & Contact Extraction
  const emailMatch = resumeText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = resumeText.match(/(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}/);
  const locationMatch =
    resumeText
      .slice(0, 650)
      .match(
        /\b([A-Z][a-zA-Z. ]{1,22},\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|USA|UK|Canada))\b/
      ) || resumeText.slice(0, 350).match(/\b(Remote(?:\s*[-/]\s*[A-Z]{2,3})?)\b/i);

  const resumeWithoutEmails = resumeText.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ');
  const linkMatches = [
    ...new Set(
      (
        resumeWithoutEmails.match(
          /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/[A-Za-z0-9_-]+|github\.com\/[A-Za-z0-9_.-]+|[a-z0-9-]+\.(?:dev|io|me|app)\b(?:\/[A-Za-z0-9_./-]*)?)/gi
        ) || []
      ).map((u) => u.replace(/[.,;)]+$/, ''))
    )
  ];

  // Candidate Full Name: first concise header line without @, digits, or URLs
  let candidateName = null;
  let candidateHeadline = null;
  for (const hLine of sections.header.slice(0, 5)) {
    const clean = hLine.split(/[|•·]/)[0].trim();
    if (
      !candidateName &&
      clean.length >= 3 &&
      clean.length <= 46 &&
      !/[@\d]/.test(clean) &&
      !/https?:|linkedin\.com|github\.com/i.test(clean)
    ) {
      candidateName = clean;
      const restParts = hLine
        .split(/[|•·]/)
        .slice(1)
        .map((s) => s.trim())
        .filter((s) => s && !/[@\d]/.test(s) && !/linkedin|github|\.com|\.io|\.dev/i.test(s));
      if (restParts.length > 0 && restParts[0].length <= 55) {
        candidateHeadline = restParts[0];
      }
      continue;
    }

    if (
      candidateName &&
      !candidateHeadline &&
      hLine.length <= 75 &&
      !/[@\d]/.test(hLine) &&
      !/linkedin|github|\.com|\.io|\.dev/i.test(hLine)
    ) {
      candidateHeadline = hLine.trim();
    }
  }

  const layoutHazards = [];
  if (meta.isScannedOrEmpty) layoutHazards.push('Scanned/image PDF without selectable text layer');
  if (meta.headerFooterContactTrap) layoutHazards.push('Contact details trapped in DOCX page header/footer');
  if (meta.textBoxesDetected > 0) layoutHazards.push(`${meta.textBoxesDetected} floating Word text box(es) (<w:txbxContent>)`);
  if (meta.tablesDetected > 0) layoutHazards.push(`${meta.tablesDetected} table structure(s) (<w:tbl>)`);
  if (meta.multiColumnDetected && meta.tablesDetected === 0) layoutHazards.push('Multi-column spatial reading-order hazard');
  if (meta.hasGarbledGlyphs) layoutHazards.push('Unmapped icon-font / private-use Unicode glyphs');

  // 2. Parse Work Experience into Discrete Role Entries
  const bulletLineRx = /^(?:[-•*▪‣◦▸▹►–—]|\d+\.)\s+(.+)/;
  const workRoles = [];
  let activeRole = null;

  const expLines = sections.experience;
  for (let i = 0; i < expLines.length; i++) {
    const line = expLines[i];
    const bulletMatch = line.match(bulletLineRx);

    if (bulletMatch) {
      if (!activeRole) {
        activeRole = {
          title: 'Unlabeled Role Entry',
          company: 'Unspecified Employer',
          location: '',
          dateRaw: 'Dates Not Detected',
          dateParsed: null,
          bullets: []
        };
        workRoles.push(activeRole);
      }
      activeRole.bullets.push(bulletMatch[1].trim());
      continue;
    }

    const lineDate = parseDateRangeFromLine(line, currentMonths);
    const nextLine = i + 1 < expLines.length ? expLines[i + 1] : '';
    const nextIsBullet = bulletLineRx.test(nextLine);
    const nextDate = !lineDate && !nextIsBullet ? parseDateRangeFromLine(nextLine, currentMonths) : null;

    if (lineDate) {
      // Single-line role header containing dates, e.g. "Security Analyst | Crestline Financial | May 2023 – Present"
      const stripped = line
        .replace(lineDate.raw, '')
        .replace(/\(\s*\)/g, '')
        .replace(/^[\s|•·,–—-]+|[\s|•·,–—-]+$/g, '')
        .trim();

      const segments = stripped
        .split(/\s*(?:\||•|·|—|–|\bat\b)\s*/)
        .map((s) => s.replace(/^[-,\s]+|[-,\s]+$/g, '').trim())
        .filter(Boolean);

      activeRole = {
        title: segments[0] || 'Role Title Not Isolated',
        company: segments[1] || 'Employer Not Isolated',
        location: segments[2] || '',
        dateRaw: lineDate.raw,
        dateParsed: lineDate,
        bullets: []
      };
      workRoles.push(activeRole);
    } else if (nextDate) {
      // Two-line role header where line 1 is Title | Company and line 2 has Dates
      const segments = line
        .split(/\s*(?:\||•|·|—|–|,)\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      const locFromNext = nextLine
        .replace(nextDate.raw, '')
        .replace(/^[\s|•·,–—-]+|[\s|•·,–—-]+$/g, '')
        .trim();

      activeRole = {
        title: segments[0] || line,
        company: segments[1] || locFromNext || 'Employer Not Isolated',
        location: segments[2] || (segments[1] ? locFromNext : ''),
        dateRaw: nextDate.raw,
        dateParsed: nextDate,
        bullets: []
      };
      workRoles.push(activeRole);
      i += 1; // consume date line
    } else if (
      line.split(/\s+/).length >= 8 &&
      activeRole &&
      STRONG_ACTION_VERBS.has(line.split(/\s+/)[0].toLowerCase().replace(/[^a-z-]/g, ''))
    ) {
      activeRole.bullets.push(line);
    } else if (line.includes('|') && line.length <= 90) {
      const segments = line.split('|').map((s) => s.trim()).filter(Boolean);
      activeRole = {
        title: segments[0] || line,
        company: segments[1] || 'Unspecified Employer',
        location: segments[2] || '',
        dateRaw: 'Dates Missing',
        dateParsed: null,
        bullets: []
      };
      workRoles.push(activeRole);
    } else if (activeRole && activeRole.bullets.length > 0) {
      // Wrapped continuation of previous bullet
      activeRole.bullets[activeRole.bullets.length - 1] += ` ${line}`;
    }
  }

  // Enrich each role with duration, quantified count, and matched JD skills
  const matchedHardSkills = jdHardSkills.filter((sk) => sk.matched);
  const enrichedRoles = workRoles.map((role) => {
    const roleText = `${role.title}\n${role.bullets.join('\n')}`;
    const durationMonths = role.dateParsed
      ? Math.max(1, role.dateParsed.end - role.dateParsed.start + 1)
      : null;

    const skillsInRole = matchedHardSkills
      .filter((sk) =>
        sk.resumeFormsUsed.some((alias) => countRegexMatches(roleText, buildTermRegex(alias)) > 0)
      )
      .map((sk) => sk.canonical);

    const quantifiedBullets = role.bullets.filter((b) => metricRx.test(b)).length;

    return {
      title: role.title,
      company: role.company,
      location: role.location,
      dateLabel: role.dateRaw,
      dateStyle: role.dateParsed ? role.dateParsed.style : 'missing',
      startMonthIdx: role.dateParsed ? role.dateParsed.start : null,
      endMonthIdx: role.dateParsed ? role.dateParsed.end : null,
      isCurrent: role.dateParsed ? role.dateParsed.isCurrent : false,
      durationLabel: durationMonths ? formatDurationMonths(durationMonths) : 'Unknown tenure',
      bulletCount: role.bullets.length,
      quantifiedBullets,
      skillsDemonstrated: skillsInRole,
      sampleBullets: role.bullets.slice(0, 3)
    };
  });

  // 3. Chronology & Timeline Diagnostics (Gaps, Overlaps, Missing Month Precision, Reverse-Chrono Check)
  const chronologyAlerts = [];
  const datedRoles = enrichedRoles.filter((r) => r.startMonthIdx !== null && r.endMonthIdx !== null);

  // Check reverse chronological order as written on resume
  for (let i = 0; i < datedRoles.length - 1; i++) {
    if (datedRoles[i].endMonthIdx + 1 < datedRoles[i + 1].endMonthIdx) {
      chronologyAlerts.push({
        severity: 'warn',
        text: `Non-reverse-chronological order: "${datedRoles[i].title}" appears above a more recent role ("${datedRoles[i + 1].title}").`
      });
      break;
    }
  }

  // Sort oldest -> newest to inspect gaps and concurrent overlaps
  const chronoSorted = [...datedRoles].sort((a, b) => a.startMonthIdx - b.startMonthIdx);
  for (let i = 0; i < chronoSorted.length - 1; i++) {
    const earlier = chronoSorted[i];
    const later = chronoSorted[i + 1];
    const gapMonths = later.startMonthIdx - earlier.endMonthIdx - 1;

    if (gapMonths >= 4) {
      chronologyAlerts.push({
        severity: 'warn',
        text: `${gapMonths}-month employment gap detected between "${earlier.title}" (ended ${formatMonthIndex(earlier.endMonthIdx)}) and "${later.title}" (started ${formatMonthIndex(later.startMonthIdx)}).`
      });
    } else if (later.startMonthIdx < earlier.endMonthIdx) {
      chronologyAlerts.push({
        severity: 'info',
        text: `Concurrent / overlapping dates between "${earlier.title}" and "${later.title}".`
      });
    }
  }

  for (const r of enrichedRoles) {
    if (r.dateStyle === 'year-only') {
      chronologyAlerts.push({
        severity: 'warn',
        text: `Year-only dates on "${r.title}" (${r.dateLabel}) — Workday and iCIMS require Month + Year to calculate exact tenure.`
      });
    } else if (r.dateStyle === 'missing') {
      chronologyAlerts.push({
        severity: 'fail',
        text: `Missing machine-readable dates on "${r.title}" — ATS parsers may drop this role from total experience years.`
      });
    }
  }

  // 4. Education, Certifications, Projects & Categorized Skills Inventory
  const educationEntries = [];
  for (let i = 0; i < sections.education.length; i++) {
    const line = sections.education[i];
    if (bulletLineRx.test(line)) continue;
    const hasDegreeCue =
      /\b(?:bachelor|master|doctor|ph\.?d|associate|b\.s\.|b\.a\.|m\.s\.|m\.a\.|mba|university|college|institute|school)\b/i.test(
        line
      );
    if (hasDegreeCue) {
      const next = sections.education[i + 1];
      if (
        next &&
        !bulletLineRx.test(next) &&
        !/\b(?:bachelor|master|doctor|ph\.?d|associate|b\.s\.|b\.a\.|m\.s\.|mba)\b/i.test(next)
      ) {
        educationEntries.push(`${line} — ${next}`);
        i += 1;
      } else {
        educationEntries.push(line);
      }
    }
  }
  if (educationEntries.length === 0 && sections.education.length > 0) {
    educationEntries.push(...sections.education.slice(0, 3));
  }

  const allResumeCerts = CERTIFICATIONS_LIST.filter((cert) =>
    cert.patterns.some((p) => p.test(resumeText))
  ).map((c) => c.canonical);

  const projectEntries = [];
  let currentProj = null;
  for (const line of sections.projects) {
    const bm = line.match(bulletLineRx);
    if (bm) {
      if (!currentProj) {
        currentProj = { name: 'Project Entry', bullets: [] };
        projectEntries.push(currentProj);
      }
      currentProj.bullets.push(bm[1].trim());
    } else {
      currentProj = { name: line.replace(/\|.*$/, '').trim(), rawHeader: line, bullets: [] };
      projectEntries.push(currentProj);
    }
  }

  // Detect all taxonomy skills present anywhere in resume for the ATS Skills Inventory
  const inventoryByCategory = {};
  for (const sk of HARD_SKILL_TAXONOMY) {
    const found = sk.aliases.some((a) => countRegexMatches(resumeText, buildTermRegex(a)) > 0);
    if (found) {
      if (!inventoryByCategory[sk.category]) inventoryByCategory[sk.category] = [];
      inventoryByCategory[sk.category].push(sk.canonical);
    }
  }

  const sectionBuckets = [
    { key: 'header', label: 'Contact Header', heading: 'Top of Document', lineCount: sections.header.length, mapped: sections.header.length > 0 },
    { key: 'summary', label: 'Summary / Profile', heading: detectedHeadings.summary || 'Not Found', lineCount: sections.summary.length, mapped: Boolean(detectedHeadings.summary) },
    { key: 'experience', label: 'Work Experience', heading: detectedHeadings.experience || 'Not Found', lineCount: sections.experience.length, mapped: Boolean(detectedHeadings.experience) },
    { key: 'projects', label: 'Projects', heading: detectedHeadings.projects || 'Not Found', lineCount: sections.projects.length, mapped: Boolean(detectedHeadings.projects) },
    { key: 'education', label: 'Education', heading: detectedHeadings.education || 'Not Found', lineCount: sections.education.length, mapped: Boolean(detectedHeadings.education) },
    { key: 'skills', label: 'Skills', heading: detectedHeadings.skills || 'Not Found', lineCount: sections.skills.length, mapped: Boolean(detectedHeadings.skills) },
    { key: 'certifications', label: 'Certifications', heading: detectedHeadings.certifications || (allResumeCerts.length ? 'Inline Detected' : 'Not Found'), lineCount: sections.certifications.length, mapped: Boolean(detectedHeadings.certifications || allResumeCerts.length) }
  ];

  return {
    identity: {
      fullName: candidateName || 'Name Not Reliably Isolated',
      headline: candidateHeadline || null,
      email: emailMatch ? emailMatch[0] : null,
      phone: phoneMatch ? phoneMatch[0] : null,
      location: locationMatch ? locationMatch[1] || locationMatch[0] : null,
      links: linkMatches.slice(0, 4),
      sourceType: meta.sourceType || 'paste',
      fileName: meta.fileName || 'Pasted Text',
      pageCount: meta.pageCount || 1,
      layoutHazards
    },
    workHistory: enrichedRoles,
    chronologyAlerts,
    educationEntries,
    certificationsFound: allResumeCerts,
    projectEntries,
    skillsInventory: inventoryByCategory,
    sectionBuckets,
    unmappedHeadings,
    unmappedLines: sections.other,
    rawLines: resumeText.split(/\r?\n/)
  };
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
  const { sections, detectedHeadings, unmappedHeadings, bullets } = parseResumeStructure(resumeText);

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
    const jdFormsLower = new Set();

    for (const { alias, rx } of aliasEntries) {
      const matches = cleanJd.match(rx);
      const c = matches ? matches.length : 0;
      if (c > 0) {
        jdCount += c;
        const surfaceForm = matches[0].replace(/^[\s([,/|-]+/, '').trim() || alias;
        jdFormsUsed.push(surfaceForm);
        jdFormsLower.add(alias.toLowerCase());
        matchedAliasSet.add(alias.toLowerCase());
      }
      reqCount += countRegexMatches(requiredText, rx);
      prefCount += countRegexMatches(preferredText, rx);
    }

    if (jdCount === 0) continue;

    matchedAliasSet.add(skill.canonical.toLowerCase());

    let resumeCount = 0;
    let exactFormMatched = false;
    const resumeFormsUsed = [];

    for (const { alias, rx } of aliasEntries) {
      const matches = resumeText.match(rx);
      const rc = matches ? matches.length : 0;
      if (rc > 0) {
        resumeCount += rc;
        const surfaceRes = matches[0].replace(/^[\s([,/|-]+/, '').trim() || alias;
        resumeFormsUsed.push(surfaceRes);
        if (jdFormsLower.has(alias.toLowerCase())) {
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

  // Augment with Dynamic Niche Technical Frameworks & Tools from the JD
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
    const aliasEntries = soft.aliases.map((a) => ({ alias: a, rx: buildTermRegex(a) }));
    const jdFormsUsed = [];
    let jdCount = 0;
    for (const { alias, rx } of aliasEntries) {
      const c = countRegexMatches(cleanJd, rx);
      if (c > 0) {
        jdCount += c;
        jdFormsUsed.push(alias);
      }
    }
    if (jdCount === 0) continue;

    const resumeFormsUsed = [];
    let resumeCount = 0;
    for (const { alias, rx } of aliasEntries) {
      const rc = countRegexMatches(resumeText, rx);
      if (rc > 0) {
        resumeCount += rc;
        resumeFormsUsed.push(alias);
      }
    }

    jdSoftSkills.push({
      canonical: soft.canonical,
      jdCount,
      resumeCount,
      matched: resumeCount > 0,
      jdFormsUsed,
      resumeFormsUsed,
      snippet: findContextSnippet(
        jdLines,
        aliasEntries.map((e) => e.rx)
      )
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
  const semanticPercent = Math.min(100, Math.round((rawCosine / 0.36) * 100));

  const roleAlignmentScore = Math.round(
    titleScore * 0.32 + yearsScore * 0.22 + degreeScore * 0.16 + semanticPercent * 0.30
  );

  // =========================================================================
  // 4. ATS PARSEABILITY & STRUCTURAL COMPLIANCE (20% Weight)
  // =========================================================================
  const parseChecks = [];
  let parsePoints = 100;

  const hasEmail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(resumeText);
  const hasPhone = /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}/.test(resumeText);
  const hasProfileLink =
    /(?:linkedin\.com\/in\/|github\.com\/|[a-z0-9-]+\.(?:io|dev|me|com|app)\b)/i.test(resumeText);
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
    /(?:\b\d+(?:\.\d+)?%|\$\s?\d+(?:[.,]\d+)?[KMBkmb]?|\b\d+(?:\.\d+)?x\b|\b\d{1,3}(?:,\d{3})+\+?|\b\d+\+?\s*(?:ms|seconds|mins|minutes|hours|days|weeks|users|clients|customers|endpoints|servers|devices|engineers|analysts|tickets|alerts|incidents|pipelines|projects|datasets|models|requests|transactions|events|clusters|nodes|RPS|QPS|TB|GB)\b)/i;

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

  const pronounCount = countRegexMatches(resumeText, /\b(?:I|my|me|myself)\b/g);

  const clichesFound = CLICHE_BUZZWORDS.filter((phrase) =>
    buildTermRegex(phrase).test(resumeText)
  );

  const stuffedKeywords = jdHardSkills
    .filter((sk) => sk.resumeCount >= 8)
    .map((sk) => `${sk.canonical} (${sk.resumeCount}x)`);

  const quantScore =
    totalBullets === 0 ? 20 : Math.min(100, Math.round((quantifiedRate / 0.45) * 100));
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
  // OVERALL WEIGHTED ATS SCORE & INTERACTIVE VENDOR BREAKDOWNS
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

  const exactHardCount = jdHardSkills.filter((s) => s.matchType === 'exact').length;
  const synonymHardCount = jdHardSkills.filter((s) => s.matchType === 'synonym').length;
  const matchedHardCount = jdHardSkills.filter((s) => s.matched).length;
  const contextualHardCount = jdHardSkills.filter((s) => s.matched && s.inExperienceContext).length;
  const reqSkills = jdHardSkills.filter((s) => s.priority === 'required');
  const reqMatchedCount = reqSkills.filter((s) => s.matched).length;

  const exactSkillRatio = jdHardSkills.length > 0 ? exactHardCount / jdHardSkills.length : 0.75;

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

  // Detailed Per-Vendor Rule Explanations for Interactive Click-to-Inspect UI
  const platforms = [
    {
      id: 'taleo-legacy',
      name: 'Taleo / Legacy Strict ATS',
      generation: '1st-Gen Exact Keyword & Linear Stream Parser',
      score: legacyStrictScore,
      note: 'Exact string matching, strict single-column & plain section parsing',
      summary:
        'Legacy enterprise filters rely on literal string matching (48% weight) and strict linear text geometry (37%) without synonym expansion.',
      factors: [
        {
          status: exactSkillRatio >= 0.72 ? 'pass' : exactSkillRatio >= 0.48 ? 'warn' : 'fail',
          impact: '48% weight',
          label: `Literal Keyword Match (${exactHardCount}/${jdHardSkills.length} exact strings)`,
          detail:
            synonymHardCount > 0
              ? `${synonymHardCount} skill(s) matched only via synonym/acronym (${jdHardSkills
                  .filter((s) => s.matchType === 'synonym')
                  .slice(0, 3)
                  .map((s) => `${s.resumeFormsUsed[0]} vs. "${s.jdFormsUsed[0]}"`)
                  .join('; ')}). Legacy boolean searches miss unexpanded aliases.`
              : exactSkillRatio >= 0.72
                ? 'Strong literal wording alignment with the job posting.'
                : `${jdHardSkills.length - exactHardCount} JD keywords are missing verbatim from your text.`
        },
        {
          status:
            meta.headerFooterContactTrap || meta.textBoxesDetected > 0
              ? 'fail'
              : meta.multiColumnDetected || meta.tablesDetected > 0
                ? 'warn'
                : 'pass',
          impact:
            meta.headerFooterContactTrap
              ? '-12 pt penalty'
              : meta.multiColumnDetected || meta.tablesDetected > 0
                ? '-10 pt penalty'
                : '0 penalties',
          label: 'Single-Column & Body-Level Stream Integrity',
          detail: meta.headerFooterContactTrap
            ? 'OOXML header/footer contact trap detected—Taleo drops header contact blocks.'
            : meta.multiColumnDetected || meta.tablesDetected > 0
              ? 'Tables or multi-column gutters risk interleaving adjacent lines during raw text extraction.'
              : 'Clean linear top-to-bottom text order with zero table or header-trap penalties.'
        },
        {
          status: missingCoreSections.length === 0 ? 'pass' : 'warn',
          impact: missingCoreSections.length === 0 ? 'Full credit' : `-${missingCoreSections.length * 3} pts`,
          label: 'Strict Section Dictionary Lookup',
          detail:
            missingCoreSections.length === 0
              ? 'All core headers (Experience, Education, Skills) match standard ATS dictionary keys.'
              : `Non-standard or missing headers (${missingCoreSections.join(', ')}) prevent clean field bucket mapping.`
        },
        {
          status: titleMatchStatus === 'exact' ? 'pass' : titleMatchStatus === 'core_match' ? 'warn' : 'fail',
          impact: '15% weight',
          label: `Verbatim Job Title Query ("${targetTitle || 'Target Role'}")`,
          detail:
            titleMatchStatus === 'exact'
              ? 'Exact target role title appears verbatim for recruiter title filters.'
              : 'Recruiters filtering Taleo by exact requisition title may rank partial title matches lower.'
        }
      ]
    },
    {
      id: 'workday-enterprise',
      name: 'Workday / iCIMS Enterprise',
      generation: 'Structured Field Extractor & Qualification Gate Engine',
      score: enterpriseWorkdayScore,
      note: 'Structured field extraction, tenure math, required qualification gates',
      summary:
        'Enterprise HCM platforms parse resumes into structured database records, computing total tenure from Month/Year spans and checking required qualification gates.',
      factors: [
        {
          status:
            reqSkills.length === 0 || reqMatchedCount / reqSkills.length >= 0.75
              ? 'pass'
              : reqMatchedCount / reqSkills.length >= 0.5
                ? 'warn'
                : 'fail',
          impact: '40% weight',
          label: `Required Skill Gate Coverage (${reqMatchedCount}/${reqSkills.length} required skills)`,
          detail:
            reqSkills.length - reqMatchedCount === 0
              ? 'Every required technical qualification detected in the JD is represented on your resume.'
              : `Missing ${reqSkills.length - reqMatchedCount} required qualification skill(s): ${reqSkills
                  .filter((s) => !s.matched)
                  .slice(0, 4)
                  .map((s) => s.canonical)
                  .join(', ')}.`
        },
        {
          status:
            dateAnalysis.isConsistentFormat && (yearsStatus === 'meets' || yearsStatus === 'not_specified')
              ? 'pass'
              : yearsStatus === 'gap'
                ? 'fail'
                : 'warn',
          impact: '20% weight',
          label: `Automated Tenure Math (${dateAnalysis.estimatedYears} yrs parsed${jdQuals.requiredYears ? ` vs. ${jdQuals.requiredYears}+ yrs req` : ''})`,
          detail: dateAnalysis.hasYearOnlyDates
            ? 'Year-only date ranges detected—Workday struggles to compute exact month duration without months (e.g. "May 2023 – Present").'
            : yearsStatus === 'gap'
              ? `Parsed timeline (${dateAnalysis.estimatedYears} yrs) falls short of the ${jdQuals.requiredYears}+ yr minimum threshold.`
              : 'Consistent Month/Year employment dates allow accurate automatic tenure summation.'
        },
        {
          status:
            (degreeStatus === 'meets' || degreeStatus === 'not_specified') &&
            certMatches.every((c) => c.matched)
              ? 'pass'
              : degreeStatus === 'missing'
                ? 'fail'
                : 'warn',
          impact: 'Qualification gate',
          label: 'Degree & Certification Screening Fields',
          detail:
            certMatches.some((c) => !c.matched)
              ? `Unmatched certification(s) mentioned in posting: ${certMatches
                  .filter((c) => !c.matched)
                  .map((c) => c.canonical)
                  .join(', ')}.`
              : `Education parsed as "${resumeDegree.label}"${jdQuals.requiredDegree ? ` against "${jdQuals.requiredDegree.label}" requirement` : ''}.`
        },
        {
          status: hasEmail && hasPhone && hasLocation ? 'pass' : !hasEmail || !hasPhone ? 'fail' : 'warn',
          impact: '28% parse wt',
          label: 'Candidate Profile Auto-Fill Fields',
          detail:
            hasEmail && hasPhone && hasLocation
              ? 'Email, phone, and geographic location cleanly populate Workday application profile fields.'
              : 'Missing phone, email, or City/State forces manual re-entry or incomplete candidate cards.'
        }
      ]
    },
    {
      id: 'greenhouse-modern',
      name: 'Greenhouse / Lever Modern',
      generation: 'Taxonomy-Normalized & Recruiter Scorecard Platform',
      score: modernGreenhouseScore,
      note: 'Synonym normalization, contextual relevance, and impact-oriented review',
      summary:
        'Modern tech ATS suites normalize common technical aliases (e.g. K8s ↔ Kubernetes) and surface resumes directly for structured human scorecard review, rewarding quantified bullet impact.',
      factors: [
        {
          status:
            jdHardSkills.length === 0 || matchedHardCount / jdHardSkills.length >= 0.75
              ? 'pass'
              : matchedHardCount / jdHardSkills.length >= 0.5
                ? 'warn'
                : 'fail',
          impact: '34% weight',
          label: `Synonym-Aware Skill Coverage (${matchedHardCount}/${jdHardSkills.length} concepts matched)`,
          detail:
            synonymHardCount > 0
              ? `Credits ${synonymHardCount} synonym/alias match(es) alongside ${exactHardCount} exact matches.`
              : 'Evaluates full domain concept coverage across aliases and canonical skills.'
        },
        {
          status:
            matchedHardCount === 0 || contextualHardCount / matchedHardCount >= 0.65 ? 'pass' : 'warn',
          impact: 'Context signal',
          label: `Skills Proven in Experience (${contextualHardCount}/${matchedHardCount} matched skills in bullets)`,
          detail:
            contextualHardCount < matchedHardCount
              ? `${matchedHardCount - contextualHardCount} matched skill(s) appear only in your Skills list—weaving them into Experience bullets strengthens hiring-manager review.`
              : 'Matched skills are backed by concrete Experience or Project bullet evidence.'
        },
        {
          status: quantifiedRate >= 0.45 && weakOpenerBullets.length === 0 ? 'pass' : quantifiedRate >= 0.25 ? 'warn' : 'fail',
          impact: '26% weight',
          label: `Recruiter Readability & Quantified Impact (${Math.round(quantifiedRate * 100)}% quantified)`,
          detail:
            quantifiedRate >= 0.45
              ? `Meets the 45%+ quantified achievement benchmark (${quantifiedCount}/${totalBullets} bullets) with ${Math.round(strongVerbRate * 100)}% strong action verbs.`
              : `Only ${quantifiedCount} of ${totalBullets} bullets contain concrete metrics (%, $, latency, volume)—key differentiator in Greenhouse scorecards.`
        },
        {
          status: semanticPercent >= 70 ? 'pass' : semanticPercent >= 48 ? 'warn' : 'fail',
          impact: '22% role fit wt',
          label: `Contextual Vocabulary Similarity (${semanticPercent}% TF-IDF fit)`,
          detail:
            'Measures overall domain terminology overlap between your achievement prose and the job description.'
        }
      ]
    }
  ];

  // =========================================================================
  // PRIORITIZED ACTIONABLE RECOMMENDATIONS
  // =========================================================================
  const missingRequired = jdHardSkills.filter((s) => !s.matched && s.priority === 'required');
  const missingPreferred = jdHardSkills.filter((s) => !s.matched && s.priority === 'preferred');
  const synonymOnly = jdHardSkills.filter((s) => s.matchType === 'synonym');

  const recommendations = [];

  if (missingRequired.length > 0) {
    const topMissing = missingRequired.slice(0, 5).map((s) => s.canonical);
    const potentialGain = Math.min(
      22,
      Math.max(3, Math.round((100 - hardSkillsScore) * 0.35 * 0.75))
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

  // Build "What the ATS Sees" structured entity profile
  const parsedProfile = buildStructuredAtsProfile({
    resumeText,
    meta,
    sections,
    detectedHeadings,
    unmappedHeadings,
    jdHardSkills,
    metricRx
  });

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
        targetSectionId: 'panelKeywordMatrix',
        label: 'Hard Skills & Keywords',
        matchedCount: matchedHardCount,
        totalCount: jdHardSkills.length
      },
      parseability: {
        score: parseabilityScore,
        weight: 20,
        targetSectionId: 'panelParseability',
        label: 'ATS Parseability & Structure',
        passCount: parseChecks.filter((c) => c.status === 'pass').length,
        totalCount: parseChecks.length
      },
      impact: {
        score: impactScore,
        weight: 20,
        targetSectionId: 'panelImpactAudit',
        label: 'Measurable Impact & Style',
        quantifiedCount,
        totalBullets
      },
      roleAlignment: {
        score: roleAlignmentScore,
        weight: 15,
        targetSectionId: 'panelQualifications',
        label: 'Role & Qualification Fit',
        titleMatchStatus,
        semanticPercent
      },
      softSkills: {
        score: softSkillsScore,
        weight: 10,
        targetSectionId: 'softSkillsFooter',
        label: 'Soft Skills & Competencies',
        matchedCount: jdSoftSkills.filter((s) => s.matched).length,
        totalCount: jdSoftSkills.length
      }
    },
    platforms,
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
    parsedProfile,
    recommendations
  };
}
