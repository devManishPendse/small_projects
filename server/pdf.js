// Server-side text extraction, one entry per page, using the legacy build of pdfjs-dist
// (pure JavaScript - no native modules, runs on Node 18+).
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export const MAX_PAGES = Number(process.env.MAX_PAGES) || 400;
const MIN_TEXT_CHARS = 20;

export class PdfError extends Error {
  constructor(message, status = 422, code = 'pdf_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** True when the buffer starts with the "%PDF-" magic within its first KB. */
export function looksLikePdf(buf) {
  return buf.subarray(0, 1024).toString('latin1').includes('%PDF-');
}

/**
 * Turns pdf.js text items into text: items on the same baseline form a line, and a larger vertical gap
 * than usual starts a new paragraph (blank line).
 */
export function itemsToText(items) {
  const lines = [];
  let line = null;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const y = it.transform?.[5] ?? 0;
    const h = it.height || Math.abs(it.transform?.[3] ?? 10) || 10;
    if (!line || Math.abs(y - line.y) > h * 0.5) {
      line = { y, h, text: '' };
      lines.push(line);
    }
    line.text += it.str;
    if (it.hasEOL) line = null;
  }
  const out = [];
  let prev = null;
  for (const l of lines) {
    const text = l.text.replace(/[ \t]+/g, ' ').trim();
    // Skip empty lines and bare page-number footers ("Page 3 of 6", "- 3 -", "3").
    if (!text || /^(?:page\s+)?-?\s*\d{1,4}\s*(?:(?:of|\/)\s*\d{1,4})?\s*-?$/i.test(text)) continue;
    // A bigger vertical gap, or a change of font size (heading <-> body), starts a new paragraph.
    if (prev && (Math.abs(prev.y - l.y) > Math.max(prev.h, l.h) * 1.7 || Math.abs(prev.h - l.h) > 1.5)) out.push('');
    out.push(text);
    prev = l;
  }
  return out.join('\n');
}

/**
 * @param {Buffer} buffer
 * @returns {Promise<{pages: {page: number, text: string}[], pageCount: number, charCount: number, info: object}>}
 */
export async function extractPages(buffer) {
  if (!looksLikePdf(buffer)) throw new PdfError('That file is not a valid PDF.', 415, 'not_pdf');
  let task;
  let pdf;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    });
    pdf = await task.promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new PdfError('This PDF is password-protected. Remove the password and upload it again.', 422, 'encrypted');
    }
    throw new PdfError('Could not read this PDF - the file looks corrupted or is not a valid PDF.', 422, 'invalid_pdf');
  }

  try {
    if (pdf.numPages > MAX_PAGES) {
      throw new PdfError(`This PDF has ${pdf.numPages} pages; the limit is ${MAX_PAGES}.`, 413, 'too_many_pages');
    }
    const pages = [];
    let charCount = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const text = itemsToText(content.items);
      page.cleanup();
      charCount += text.length;
      pages.push({ page: n, text });
    }
    if (charCount < MIN_TEXT_CHARS) {
      throw new PdfError(
        'No extractable text found. This looks like a scanned or image-only PDF - DocTalk needs a PDF with selectable text (try running OCR on it first).',
        422,
        'no_text',
      );
    }
    let info = {};
    try {
      info = (await pdf.getMetadata())?.info ?? {};
    } catch { /* metadata is optional */ }
    return { pages, pageCount: pdf.numPages, charCount, info };
  } finally {
    await task?.destroy?.();
  }
}
