/**
 * Gold-Standard ATS-Safe Resume Exporter (.docx OOXML & Formatted Printable PDF HTML)
 * Converts plain-text tailored drafts into a classic single-column Harvard / Jake's-Resume
 * structure with zero tables, zero floating text boxes, body-level contact headers,
 * right-aligned tab-stop dates, and bold skill categories.
 */

import { SECTION_HEADING_PATTERNS, parseDateRangeFromLine } from './ats-engine.js';

const CANONICAL_SECTION_TITLES = {
  summary: 'PROFESSIONAL SUMMARY',
  experience: 'PROFESSIONAL EXPERIENCE',
  projects: 'PROJECTS',
  education: 'EDUCATION',
  skills: 'TECHNICAL SKILLS',
  certifications: 'CERTIFICATIONS'
};

const TRAILING_SINGLE_DATE_RX =
  /\b(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(?:19|20)\d{2}|(?:0?[1-9]|1[0-2])\/(?:19|20)\d{2}|(?:Class\s+of\s+|Expected\s+)?(?:19|20)\d{2})\s*$/i;

const BULLET_LINE_RX = /^(?:[-•*▪‣◦▸▹►–—]|\d+\.)\s+(.+)/;

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parse tailored plain-text resume into a clean single-column AST for DOCX & PDF rendering.
 */
export function parseTailoredResumeToDocument(resumeText) {
  const rawLines = (resumeText || '').split(/\r?\n/);
  const now = new Date();
  const currentMonths = now.getFullYear() * 12 + now.getMonth();

  const headerLines = [];
  const rawSections = [];
  let activeSection = null;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const cleanHeadingCandidate = trimmed.replace(/^[-—–=_#*|\s]+|[-—–=_#*|\s:]+$/g, '').trim();
    let matchedKey = null;

    if (cleanHeadingCandidate.length >= 3 && cleanHeadingCandidate.length <= 48) {
      for (const [secKey, pat] of Object.entries(SECTION_HEADING_PATTERNS)) {
        if (pat.test(cleanHeadingCandidate)) {
          matchedKey = secKey;
          break;
        }
      }
    }

    if (matchedKey) {
      const displayTitle = /skills\s*&\s*certifications/i.test(cleanHeadingCandidate)
        ? 'SKILLS & CERTIFICATIONS'
        : CANONICAL_SECTION_TITLES[matchedKey] || cleanHeadingCandidate.toUpperCase();
      activeSection = { key: matchedKey, title: displayTitle, lines: [] };
      rawSections.push(activeSection);
      continue;
    }

    // Also allow clean custom ALL-CAPS section headers after header block
    if (
      (activeSection || headerLines.length >= 2) &&
      cleanHeadingCandidate.length >= 4 &&
      cleanHeadingCandidate.length <= 36 &&
      /^[A-Z][A-Z\s&/]+$/.test(cleanHeadingCandidate) &&
      !/\b(?:19|20)\d{2}\b/.test(cleanHeadingCandidate) &&
      !cleanHeadingCandidate.includes('|') &&
      !/@/.test(cleanHeadingCandidate)
    ) {
      activeSection = { key: 'custom', title: cleanHeadingCandidate.toUpperCase(), lines: [] };
      rawSections.push(activeSection);
      continue;
    }

    if (!activeSection) {
      headerLines.push(trimmed);
    } else {
      activeSection.lines.push(trimmed);
    }
  }

  // Parse Candidate Header (Name, Optional Headline, Contact Items)
  let fullName = 'Candidate Name';
  let headline = '';
  const contactTokens = [];

  if (headerLines.length > 0) {
    const firstParts = headerLines[0].split(/\s*[|•·]\s*/).map((s) => s.trim()).filter(Boolean);
    fullName = firstParts[0] || headerLines[0];
    for (const extra of firstParts.slice(1)) {
      if (!headline && !/[@\d]/.test(extra) && !/\.com|\.io|\.dev|linkedin|github/i.test(extra)) {
        headline = extra;
      } else {
        contactTokens.push(extra);
      }
    }

    for (const hLine of headerLines.slice(1)) {
      const parts = hLine.split(/\s*[|•·]\s*/).map((s) => s.trim()).filter(Boolean);
      if (
        parts.length === 1 &&
        !headline &&
        !/[@\d]/.test(parts[0]) &&
        !/\.com|\.io|\.dev|linkedin|github/i.test(parts[0]) &&
        parts[0].length <= 72
      ) {
        headline = parts[0];
      } else {
        contactTokens.push(...parts);
      }
    }
  }

  // Transform each section's raw lines into structured typographic blocks
  const sections = rawSections.map((sec) => {
    const blocks = [];
    for (let i = 0; i < sec.lines.length; i++) {
      const line = sec.lines[i];
      const bulletMatch = line.match(BULLET_LINE_RX);

      if (bulletMatch) {
        blocks.push({ kind: 'bullet', text: bulletMatch[1].trim() });
        continue;
      }

      // Check Skill Category prefix ("Languages: TypeScript, Python...")
      const skillCatMatch =
        (sec.key === 'skills' || sec.key === 'certifications') &&
        line.match(/^([A-Za-z0-9\s&/+.-]{2,34}):\s+(.+)$/);
      if (skillCatMatch) {
        blocks.push({
          kind: 'skillCategory',
          label: skillCatMatch[1].trim(),
          values: skillCatMatch[2].trim()
        });
        continue;
      }

      // Check Role / Education / Project header line with Date Range or Trailing Graduation Date
      if (sec.key !== 'summary' && sec.key !== 'skills') {
        const rangeMatch = parseDateRangeFromLine(line, currentMonths);
        if (rangeMatch) {
          const leftPart = line
            .replace(rangeMatch.raw, '')
            .replace(/\(\s*\)/g, '')
            .replace(/^[\s|•·,–—-]+|[\s|•·,–—-]+$/g, '')
            .trim();
          const segs = leftPart
            .split(/\s*(?:\||•|·|—|–)\s*/)
            .map((s) => s.trim())
            .filter(Boolean);

          blocks.push({
            kind: 'entryHeader',
            primary: segs[0] || leftPart || line,
            secondary: segs.slice(1).join(' · '),
            date: rangeMatch.raw
          });
          continue;
        }

        // Check pipe-separated or trailing single date (e.g. "Metropolitan State University | May 2021" or "B.A. in Economics, State University, 2021")
        const singleDateMatch = line.match(TRAILING_SINGLE_DATE_RX);
        if (singleDateMatch && line.length <= 115) {
          const dateStr = singleDateMatch[0].trim();
          const leftPart = line
            .slice(0, line.length - singleDateMatch[0].length)
            .replace(/^[\s|•·,–—-]+|[\s|•·,–—-]+$/g, '')
            .trim();

          if (leftPart.length >= 3) {
            const segs = leftPart
              .split(/\s*(?:\||•|·|—|–)\s*/)
              .map((s) => s.trim())
              .filter(Boolean);
            const prevBlock = blocks[blocks.length - 1];
            const isSubLine = prevBlock && prevBlock.kind === 'subhead';

            blocks.push({
              kind: isSubLine ? 'entrySubHeader' : 'entryHeader',
              primary: segs[0] || leftPart,
              secondary: segs.slice(1).join(' · '),
              date: dateStr
            });
            continue;
          }
        }

        // Standalone Project or Degree title line preceding bullets or institution line
        const nextLine = sec.lines[i + 1] || '';
        if (
          line.length <= 92 &&
          (BULLET_LINE_RX.test(nextLine) || TRAILING_SINGLE_DATE_RX.test(nextLine) || parseDateRangeFromLine(nextLine, currentMonths))
        ) {
          const segs = line.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
          blocks.push({
            kind: 'subhead',
            primary: segs[0] || line,
            secondary: segs.slice(1).join(' · ')
          });
          continue;
        }
      }

      blocks.push({ kind: 'paragraph', text: line });
    }

    return {
      key: sec.key,
      title: sec.title,
      blocks
    };
  });

  return {
    fullName,
    headline,
    contactTokens,
    sections
  };
}

/**
 * Render clean HTML markup for the Formatted Resume Preview & Printable PDF Sheet.
 */
export function renderFormattedResumeHtml(resumeText, { compact = false } = {}) {
  const doc = parseTailoredResumeToDocument(resumeText);
  const densityClass = compact ? 'is-compact' : 'is-standard';

  const contactHtml = doc.contactTokens.length
    ? `<div class="res-doc-contact">${doc.contactTokens.map((t) => `<span>${escapeHtml(t)}</span>`).join('<span class="res-doc-sep" aria-hidden="true">|</span>')}</div>`
    : '';

  const headlineHtml = doc.headline
    ? `<div class="res-doc-headline">${escapeHtml(doc.headline)}</div>`
    : '';

  const sectionsHtml = doc.sections
    .map((sec) => {
      const blocksHtml = [];
      let openList = false;

      const closeListIfNeeded = () => {
        if (openList) {
          blocksHtml.push('</ul>');
          openList = false;
        }
      };

      for (const b of sec.blocks) {
        if (b.kind === 'bullet') {
          if (!openList) {
            blocksHtml.push('<ul class="res-doc-bullets">');
            openList = true;
          }
          blocksHtml.push(`<li>${escapeHtml(b.text)}</li>`);
          continue;
        }

        closeListIfNeeded();

        if (b.kind === 'entryHeader') {
          blocksHtml.push(`
            <div class="res-doc-entry-row">
              <div class="res-doc-entry-left">
                <strong class="res-doc-role">${escapeHtml(b.primary)}</strong>${b.secondary ? `<span class="res-doc-org"> | ${escapeHtml(b.secondary)}</span>` : ''}
              </div>
              <div class="res-doc-entry-date">${escapeHtml(b.date)}</div>
            </div>
          `);
        } else if (b.kind === 'entrySubHeader') {
          blocksHtml.push(`
            <div class="res-doc-entry-row is-sub">
              <div class="res-doc-entry-left">
                <span class="res-doc-org">${escapeHtml(b.primary)}${b.secondary ? ` · ${escapeHtml(b.secondary)}` : ''}</span>
              </div>
              <div class="res-doc-entry-date">${escapeHtml(b.date)}</div>
            </div>
          `);
        } else if (b.kind === 'subhead') {
          blocksHtml.push(`
            <div class="res-doc-subhead">
              <strong>${escapeHtml(b.primary)}</strong>${b.secondary ? `<span> | ${escapeHtml(b.secondary)}</span>` : ''}
            </div>
          `);
        } else if (b.kind === 'skillCategory') {
          blocksHtml.push(`
            <p class="res-doc-skill-line"><strong>${escapeHtml(b.label)}:</strong> ${escapeHtml(b.values)}</p>
          `);
        } else {
          blocksHtml.push(`<p class="res-doc-para">${escapeHtml(b.text)}</p>`);
        }
      }

      closeListIfNeeded();

      return `
        <section class="res-doc-section">
          <h2 class="res-doc-sec-title">${escapeHtml(sec.title)}</h2>
          ${blocksHtml.join('\n')}
        </section>
      `;
    })
    .join('\n');

  return `
    <div class="res-doc-sheet ${densityClass}">
      <header class="res-doc-header">
        <h1 class="res-doc-name">${escapeHtml(doc.fullName)}</h1>
        ${headlineHtml}
        ${contactHtml}
      </header>
      ${sectionsHtml}
    </div>
  `;
}

/* ==========================================================================
   Zero-Dependency Native OOXML (.docx) ZIP Archive Builder
   ========================================================================== */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRawBytes(rawBytes) {
  if (typeof CompressionStream === 'undefined') {
    return { method: 0, data: rawBytes };
  }
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(rawBytes);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return { method: 8, data: new Uint8Array(buf) };
  } catch {
    return { method: 0, data: rawBytes };
  }
}

async function createZipArrayBuffer(filesMap) {
  const encoder = new TextEncoder();
  const entries = [];

  for (const [path, xmlContent] of Object.entries(filesMap)) {
    const nameBytes = encoder.encode(path);
    const rawBytes = encoder.encode(xmlContent);
    const crc = crc32Bytes(rawBytes);
    const { method, data: compBytes } = await deflateRawBytes(rawBytes);

    entries.push({
      nameBytes,
      rawLen: rawBytes.length,
      compBytes,
      compLen: compBytes.length,
      crc,
      method
    });
  }

  let localTotalSize = 0;
  let centralTotalSize = 0;
  for (const e of entries) {
    e.localOffset = localTotalSize;
    localTotalSize += 30 + e.nameBytes.length + e.compLen;
    centralTotalSize += 46 + e.nameBytes.length;
  }

  const totalSize = localTotalSize + centralTotalSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  let ptr = 0;
  // Write Local File Headers + Compressed Payloads
  for (const e of entries) {
    view.setUint32(ptr, 0x04034b50, true); // Local file header signature
    view.setUint16(ptr + 4, 20, true); // Version needed (2.0)
    view.setUint16(ptr + 6, 0x0800, true); // UTF-8 filename bit
    view.setUint16(ptr + 8, e.method, true); // Compression method (8 = deflate, 0 = store)
    view.setUint16(ptr + 10, 0, true); // Mod time
    view.setUint16(ptr + 12, 0x5921, true); // Mod date
    view.setUint32(ptr + 14, e.crc, true);
    view.setUint32(ptr + 18, e.compLen, true);
    view.setUint32(ptr + 22, e.rawLen, true);
    view.setUint16(ptr + 26, e.nameBytes.length, true);
    view.setUint16(ptr + 28, 0, true); // Extra field len
    out.set(e.nameBytes, ptr + 30);
    out.set(e.compBytes, ptr + 30 + e.nameBytes.length);
    ptr += 30 + e.nameBytes.length + e.compLen;
  }

  const cdStart = ptr;
  // Write Central Directory Headers
  for (const e of entries) {
    view.setUint32(ptr, 0x02014b50, true); // Central directory signature
    view.setUint16(ptr + 4, 20, true); // Version made by
    view.setUint16(ptr + 6, 20, true); // Version needed
    view.setUint16(ptr + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(ptr + 10, e.method, true);
    view.setUint16(ptr + 12, 0, true);
    view.setUint16(ptr + 14, 0x5921, true);
    view.setUint32(ptr + 16, e.crc, true);
    view.setUint32(ptr + 20, e.compLen, true);
    view.setUint32(ptr + 24, e.rawLen, true);
    view.setUint16(ptr + 28, e.nameBytes.length, true);
    view.setUint16(ptr + 30, 0, true); // Extra len
    view.setUint16(ptr + 32, 0, true); // Comment len
    view.setUint16(ptr + 34, 0, true); // Disk start
    view.setUint16(ptr + 36, 0, true); // Internal attrs
    view.setUint32(ptr + 38, 0, true); // External attrs
    view.setUint32(ptr + 42, e.localOffset, true);
    out.set(e.nameBytes, ptr + 46);
    ptr += 46 + e.nameBytes.length;
  }

  // Write End of Central Directory (EOCD)
  view.setUint32(ptr, 0x06054b50, true);
  view.setUint16(ptr + 4, 0, true);
  view.setUint16(ptr + 6, 0, true);
  view.setUint16(ptr + 8, entries.length, true);
  view.setUint16(ptr + 10, entries.length, true);
  view.setUint32(ptr + 12, centralTotalSize, true);
  view.setUint32(ptr + 16, cdStart, true);
  view.setUint16(ptr + 20, 0, true);

  return out.buffer;
}

function buildDocxDocumentXml(doc, { compact = false } = {}) {
  // US Letter = 12240 x 15840 twips
  const marginV = compact ? 648 : 900; // 0.45in vs 0.625in
  const marginH = compact ? 792 : 1008; // 0.55in vs 0.7in
  const rightTabPos = 12240 - marginH * 2;

  const szName = compact ? 30 : 34; // 15pt vs 17pt
  const szHeadline = compact ? 19 : 21; // 9.5pt vs 10.5pt
  const szContact = compact ? 18 : 19; // 9pt vs 9.5pt
  const szSec = compact ? 19 : 21; // 9.5pt vs 10.5pt
  const szBody = compact ? 18 : 20; // 9pt vs 10pt

  const spAfterBody = compact ? 36 : 64;
  const spAfterEntry = compact ? 24 : 44;
  const spBeforeSec = compact ? 130 : 190;
  const spAfterSec = compact ? 52 : 80;
  const lineHeight = compact ? 248 : 268; // ~1.03x vs 1.12x

  const runXml = (text, { bold = false, italic = false, size = szBody, color = '111111' } = {}) => `
    <w:r>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        ${bold ? '<w:b/>' : ''}
        ${italic ? '<w:i/>' : ''}
        <w:color w:val="${color}"/>
        <w:sz w:val="${size}"/>
        <w:szCs w:val="${size}"/>
      </w:rPr>
      <w:t xml:space="preserve">${escapeXml(text)}</w:t>
    </w:r>`;

  const paragraphs = [];

  // 1. Body-level Candidate Header (never inside <w:hdr> so strict ATS parsers never miss contact info!)
  paragraphs.push(`
    <w:p>
      <w:pPr>
        <w:jc w:val="center"/>
        <w:spacing w:before="0" w:after="${doc.headline || doc.contactTokens.length ? 36 : 100}" w:line="240" w:lineRule="auto"/>
      </w:pPr>
      ${runXml(doc.fullName, { bold: true, size: szName, color: '0F172A' })}
    </w:p>`);

  if (doc.headline) {
    paragraphs.push(`
      <w:p>
        <w:pPr>
          <w:jc w:val="center"/>
          <w:spacing w:before="0" w:after="36" w:line="240" w:lineRule="auto"/>
        </w:pPr>
        ${runXml(doc.headline, { bold: true, size: szHeadline, color: '334155' })}
      </w:p>`);
  }

  if (doc.contactTokens.length > 0) {
    paragraphs.push(`
      <w:p>
        <w:pPr>
          <w:jc w:val="center"/>
          <w:spacing w:before="0" w:after="${compact ? 80 : 120}" w:line="240" w:lineRule="auto"/>
        </w:pPr>
        ${runXml(doc.contactTokens.join('  |  '), { size: szContact, color: '334155' })}
      </w:p>`);
  }

  // 2. Single-Column Sections
  for (const sec of doc.sections) {
    paragraphs.push(`
      <w:p>
        <w:pPr>
          <w:keepNext/>
          <w:pBdr>
            <w:bottom w:val="single" w:sz="6" w:space="2" w:color="1E293B"/>
          </w:pBdr>
          <w:spacing w:before="${spBeforeSec}" w:after="${spAfterSec}" w:line="240" w:lineRule="auto"/>
        </w:pPr>
        ${runXml(sec.title, { bold: true, size: szSec, color: '0F172A' })}
      </w:p>`);

    for (const b of sec.blocks) {
      if (b.kind === 'entryHeader' || b.kind === 'entrySubHeader') {
        const isPrimary = b.kind === 'entryHeader';
        paragraphs.push(`
          <w:p>
            <w:pPr>
              <w:keepNext/>
              <w:tabs>
                <w:tab w:val="right" w:pos="${rightTabPos}"/>
              </w:tabs>
              <w:spacing w:before="${isPrimary ? (compact ? 56 : 88) : 0}" w:after="${spAfterEntry}" w:line="${lineHeight}" w:lineRule="auto"/>
            </w:pPr>
            ${runXml(b.primary, { bold: isPrimary, italic: !isPrimary, size: szBody })}
            ${b.secondary ? runXml(` | ${b.secondary}`, { italic: isPrimary, size: szBody, color: '334155' }) : ''}
            <w:r><w:tab/></w:r>
            ${runXml(b.date, { bold: isPrimary, size: szBody, color: '334155' })}
          </w:p>`);
      } else if (b.kind === 'subhead') {
        paragraphs.push(`
          <w:p>
            <w:pPr>
              <w:keepNext/>
              <w:spacing w:before="${compact ? 56 : 84}" w:after="24" w:line="${lineHeight}" w:lineRule="auto"/>
            </w:pPr>
            ${runXml(b.primary, { bold: true, size: szBody })}
            ${b.secondary ? runXml(` | ${b.secondary}`, { italic: true, size: szBody, color: '334155' }) : ''}
          </w:p>`);
      } else if (b.kind === 'bullet') {
        paragraphs.push(`
          <w:p>
            <w:pPr>
              <w:ind w:left="260" w:hanging="150"/>
              <w:spacing w:before="0" w:after="${spAfterBody}" w:line="${lineHeight}" w:lineRule="auto"/>
            </w:pPr>
            ${runXml('•  ', { bold: true, size: szBody })}
            ${runXml(b.text, { size: szBody })}
          </w:p>`);
      } else if (b.kind === 'skillCategory') {
        paragraphs.push(`
          <w:p>
            <w:pPr>
              <w:spacing w:before="0" w:after="${spAfterBody}" w:line="${lineHeight}" w:lineRule="auto"/>
            </w:pPr>
            ${runXml(`${b.label}: `, { bold: true, size: szBody })}
            ${runXml(b.values, { size: szBody })}
          </w:p>`);
      } else {
        paragraphs.push(`
          <w:p>
            <w:pPr>
              <w:spacing w:before="0" w:after="${spAfterBody}" w:line="${lineHeight}" w:lineRule="auto"/>
            </w:pPr>
            ${runXml(b.text, { size: szBody })}
          </w:p>`);
      }
    }
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join('\n')}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="${marginV}" w:right="${marginH}" w:bottom="${marginV}" w:left="${marginH}" w:header="360" w:footer="360" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

/**
 * Generate a real, single-column ATS-safe .docx Blob from plain-text resume draft.
 */
export async function generateAtsSafeDocxArrayBuffer(resumeText, { compact = false } = {}) {
  const doc = parseTailoredResumeToDocument(resumeText);
  const documentXml = buildDocxDocumentXml(doc, { compact });

  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="${compact ? 18 : 20}"/>
        <w:szCs w:val="${compact ? 18 : 20}"/>
        <w:lang w:val="en-US"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`,
    'word/document.xml': documentXml
  };

  return createZipArrayBuffer(files);
}

export async function generateAtsSafeDocxBlob(resumeText, options = {}) {
  const buffer = await generateAtsSafeDocxArrayBuffer(resumeText, options);
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
}
