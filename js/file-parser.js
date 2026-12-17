/**
 * Client-side Resume & Job Posting Document Parser
 * Supports PDF (via self-hosted PDF.js), DOCX (via Mammoth + native ZIP XML structural inspector),
 * and plain text (.txt, .md) with real file-level ATS parseability diagnostics.
 */

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('../vendor/pdf.min.mjs').then((mod) => {
      const workerUrl = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).toString();
      mod.GlobalWorkerOptions.workerSrc = workerUrl;
      return mod;
    });
  }
  return pdfjsLibPromise;
}

/**
 * Minimal native browser ZIP reader using DecompressionStream('deflate-raw')
 * Used to inspect DOCX internal OOXML files (word/document.xml, word/header*.xml)
 * for tables, floating text boxes, embedded images, and header/footer contact traps.
 */
async function readZipEntries(arrayBuffer, targetPaths) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const results = {};

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return results;

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  let ptr = cdOffset;
  for (let e = 0; e < totalEntries && ptr + 46 <= bytes.length; e++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compression = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    const shouldExtract = targetPaths.some((matcher) =>
      typeof matcher === 'string' ? fileName === matcher : matcher.test(fileName)
    );
    if (!shouldExtract) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = bytes.subarray(dataStart, dataStart + compSize);

    try {
      if (compression === 0) {
        results[fileName] = decoder.decode(compressedSlice);
      } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compressedSlice);
        writer.close();
        const decompressedBuf = await new Response(ds.readable).arrayBuffer();
        results[fileName] = decoder.decode(decompressedBuf);
      }
    } catch {
      // Gracefully skip malformed entry
    }
  }

  return results;
}

/**
 * Parse a PDF file and run structural layout diagnostics (page count, text layer density,
 * multi-column reading-order hazards, and icon-font/ligature corruption).
 */
async function parsePdfFile(file) {
  const pdfjsLib = await getPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  const pageTexts = [];
  let totalItems = 0;
  let twoColumnRowCount = 0;
  let totalAnalyzedRows = 0;
  let hasGarbledGlyphs = false;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    const pageWidth = viewport.width || 612;
    const content = await page.getTextContent();

    const items = content.items
      .filter((item) => typeof item.str === 'string' && item.str.length > 0)
      .map((item) => ({
        str: item.str,
        x: item.transform ? item.transform[4] : 0,
        y: item.transform ? item.transform[5] : 0,
        width: item.width || 0,
        hasEOL: Boolean(item.hasEOL)
      }));

    totalItems += items.length;

    // Group items into horizontal visual lines by Y coordinate tolerance (3.5pt)
    const sorted = [...items].sort((a, b) => {
      if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
      return a.x - b.x;
    });

    const rows = [];
    for (const item of sorted) {
      if (/[\uFFFD\uE000-\uF8FF]/.test(item.str)) {
        hasGarbledGlyphs = true;
      }
      const lastRow = rows[rows.length - 1];
      if (!lastRow || Math.abs(lastRow.y - item.y) > 3.5) {
        rows.push({ y: item.y, items: [item] });
      } else {
        lastRow.items.push(item);
      }
    }

    const lines = [];
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      let lineStr = '';
      let prevEnd = null;
      let hasWideMidPageGap = false;

      for (const seg of row.items) {
        if (prevEnd !== null) {
          const gap = seg.x - prevEnd;
          // Detect wide mid-page column gutter (not right-aligned date on margin)
          if (
            gap > 36 &&
            prevEnd > pageWidth * 0.14 &&
            seg.x > pageWidth * 0.34 &&
            seg.x < pageWidth * 0.72 &&
            seg.str.trim().length > 10
          ) {
            hasWideMidPageGap = true;
          }
          if (gap > 4) {
            lineStr += ' ';
          }
        }
        lineStr += seg.str;
        prevEnd = seg.x + seg.width;
      }

      const trimmed = lineStr.replace(/\s+/g, ' ').trim();
      if (trimmed) {
        lines.push(trimmed);
        totalAnalyzedRows++;
        if (hasWideMidPageGap) {
          twoColumnRowCount++;
        }
      }
    }

    pageTexts.push(lines.join('\n'));
  }

  const fullText = pageTexts.join('\n\n').trim();
  const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const isScannedOrEmpty = pdf.numPages >= 1 && wordCount < 30;
  const multiColumnDetected =
    twoColumnRowCount >= 7 && totalAnalyzedRows > 0 && twoColumnRowCount / totalAnalyzedRows >= 0.16;

  return {
    text: fullText,
    meta: {
      sourceType: 'pdf',
      fileName: file.name,
      fileSizeKB: Math.round(file.size / 102.4) / 10,
      pageCount: pdf.numPages,
      extractedItems: totalItems,
      isScannedOrEmpty,
      multiColumnDetected,
      twoColumnRowCount,
      hasGarbledGlyphs,
      tablesDetected: 0,
      textBoxesDetected: 0,
      embeddedImagesDetected: 0,
      headerFooterContactTrap: false
    }
  };
}

/**
 * Parse a DOCX file via Mammoth and inspect internal OOXML structure for ATS hazards.
 */
async function parseDocxFile(file) {
  const arrayBuffer = await file.arrayBuffer();

  if (!window.mammoth) {
    throw new Error('DOCX parser library (Mammoth) failed to initialize.');
  }

  const [rawResult, xmlEntries] = await Promise.all([
    window.mammoth.extractRawText({ arrayBuffer }),
    readZipEntries(arrayBuffer, ['word/document.xml', /^word\/(header|footer)\d*\.xml$/])
  ]);

  const docXml = xmlEntries['word/document.xml'] || '';
  const headerFooterXml = Object.entries(xmlEntries)
    .filter(([name]) => name.startsWith('word/header') || name.startsWith('word/footer'))
    .map(([, xml]) => xml)
    .join('\n');

  const tablesDetected = (docXml.match(/<w:tbl[\s>]/g) || []).length;
  const textBoxesDetected = (docXml.match(/<w:txbxContent[\s>]/g) || []).length;
  const embeddedImagesDetected = (docXml.match(/<w:(drawing|pict)[\s>]/g) || []).length;

  // Strip XML tags from header/footer to see if email or phone lives exclusively in header/footer
  const headerPlain = headerFooterXml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const bodyText = (rawResult.value || '').trim();

  const emailRegex = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const phoneRegex = /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}/;

  const headerHasContact = emailRegex.test(headerPlain) || phoneRegex.test(headerPlain);
  const bodyMissingContact = !emailRegex.test(bodyText) || !phoneRegex.test(bodyText);
  const headerFooterContactTrap = Boolean(headerHasContact && bodyMissingContact);

  // Combine header text (if any wasn't already included by Mammoth) so user sees what was found,
  // while keeping the headerFooterContactTrap flag active so the ATS report flags the risk!
  const combinedText =
    headerPlain && !bodyText.includes(headerPlain.slice(0, 24))
      ? `${headerPlain}\n\n${bodyText}`.trim()
      : bodyText;

  return {
    text: combinedText,
    meta: {
      sourceType: 'docx',
      fileName: file.name,
      fileSizeKB: Math.round(file.size / 102.4) / 10,
      pageCount: Math.max(1, Math.round((combinedText.split(/\s+/).length || 1) / 475)),
      isScannedOrEmpty: combinedText.split(/\s+/).filter(Boolean).length < 20,
      multiColumnDetected: tablesDetected >= 1 || /<w:cols[^>]*w:num="[2-9]"/.test(docXml),
      hasGarbledGlyphs: /[\uFFFD\uE000-\uF8FF]/.test(combinedText),
      tablesDetected,
      textBoxesDetected,
      embeddedImagesDetected,
      headerFooterContactTrap
    }
  };
}

/**
 * Parse a plain-text or Markdown file (.txt, .md).
 */
async function parseTextFile(file) {
  const text = (await file.text()).trim();
  return {
    text,
    meta: {
      sourceType: 'txt',
      fileName: file.name,
      fileSizeKB: Math.round(file.size / 102.4) / 10,
      pageCount: Math.max(1, Math.round((text.split(/\s+/).length || 1) / 475)),
      isScannedOrEmpty: text.length < 25,
      multiColumnDetected: false,
      hasGarbledGlyphs: /[\uFFFD\uE000-\uF8FF]/.test(text),
      tablesDetected: 0,
      textBoxesDetected: 0,
      embeddedImagesDetected: 0,
      headerFooterContactTrap: false
    }
  };
}

/**
 * Unified entry point for resume or job posting file uploads.
 */
export async function parseUploadedDocument(file) {
  if (!file) throw new Error('No file provided.');
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return parsePdfFile(file);
  }
  if (
    lower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return parseDocxFile(file);
  }
  if (lower.endsWith('.doc')) {
    throw new Error(
      'Legacy binary .doc (Word 97–2003) files cannot be reliably parsed in-browser. Please save as .docx or .pdf.'
    );
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || file.type.startsWith('text/')) {
    return parseTextFile(file);
  }

  throw new Error(`Unsupported file format "${file.name}". Upload a .pdf, .docx, or .txt file.`);
}
