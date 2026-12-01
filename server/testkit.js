// Shared helpers for the tests: boots the real Express app on an ephemeral port with a throw-away data dir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { createApp } from './app.js';
import { createStore } from './store.js';

process.env.NODE_ENV = 'test';
delete process.env.ANTHROPIC_API_KEY; // tests always run in demo mode
delete process.env.ANTHROPIC_AUTH_TOKEN;

export async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctalk-test-'));
  const store = createStore(dir);
  const server = await new Promise((resolve) => {
    const s = createApp(store).listen(0, () => resolve(s));
  });
  server.unref(); // never keep the test process alive, even if a close() hook does not run
  process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () =>
    new Promise((resolve) => {
      server.close(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        resolve();
      });
      server.closeAllConnections?.();
    });
  return { base, store, close, dir };
}

/** Builds a small PDF in memory. `pages` is an array of strings; an empty string yields a page with no text. */
export function makePdf(pages) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'LETTER' });
    const bufs = [];
    doc.on('data', (b) => bufs.push(b));
    doc.on('end', () => resolve(Buffer.concat(bufs)));
    pages.forEach((text, i) => {
      if (i) doc.addPage();
      if (text) doc.fontSize(12).text(text);
      else doc.rect(60, 60, 200, 100).fill('#cccccc'); // image-only style page: graphics but no text
    });
    doc.end();
  });
}

export function pdfForm(buffer, name = 'test.pdf', type = 'application/pdf') {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), name);
  return form;
}

/** Reads an SSE response into [{event, data}]. */
export async function readSse(res) {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter(Boolean)
    .map((frame) => {
      const event = /^event: (.*)$/m.exec(frame)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(frame)?.[1] ?? 'null');
      return { event, data };
    });
}
