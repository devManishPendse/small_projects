// Tiny JSON-file persistence: server/data/expenses.json + server/data/receipts/<imageId>.<ext>
// Single-process, synchronous, atomic (write temp file then rename) - plenty for a personal expense tracker.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { round2 } from './receipt.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const IMAGE_ID_RE = /^rc_[a-f0-9]{16}$/;
const EXTS = ['jpg', 'png', 'webp'];
export const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;

export function createStore(dataDir = process.env.DATA_DIR || path.join(here, 'data')) {
  const file = path.join(dataDir, 'expenses.json');
  const receiptsDir = path.join(dataDir, 'receipts');
  fs.mkdirSync(receiptsDir, { recursive: true });

  let expenses = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(parsed?.expenses)) expenses = parsed.expenses;
  } catch {
    /* first run, or unreadable file: start empty (the old file is left untouched until the next write) */
  }

  const persist = () => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, expenses }, null, 2));
    fs.renameSync(tmp, file);
  };

  const imagePath = (imageId) => {
    if (!IMAGE_ID_RE.test(imageId)) return null;
    for (const ext of EXTS) {
      const p = path.join(receiptsDir, `${imageId}.${ext}`);
      if (fs.existsSync(p)) return { path: p, mime: MIME_BY_EXT[ext] };
    }
    return null;
  };

  const referenced = (imageId, exceptExpenseId) => expenses.some((e) => e.imageId === imageId && e.id !== exceptExpenseId);

  const removeImage = (imageId) => {
    const found = imageId && imagePath(imageId);
    if (found) fs.rmSync(found.path, { force: true });
  };

  return {
    dataDir,
    receiptsDir,

    all: () => expenses,
    get: (id) => expenses.find((e) => e.id === id) || null,

    create(value) {
      const now = new Date().toISOString();
      const expense = { id: newId('ex'), ...value, createdAt: now, updatedAt: now };
      expenses.push(expense);
      persist();
      return expense;
    },

    replace(id, value) {
      const i = expenses.findIndex((e) => e.id === id);
      if (i < 0) return null;
      const prev = expenses[i];
      // The receipt image is immutable once attached; an update keeps it unless a new one is given.
      const imageId = value.imageId ?? prev.imageId ?? null;
      expenses[i] = { ...value, imageId, id, createdAt: prev.createdAt, updatedAt: new Date().toISOString() };
      if (prev.imageId && prev.imageId !== imageId && !referenced(prev.imageId, id)) removeImage(prev.imageId);
      persist();
      return expenses[i];
    },

    remove(id) {
      const i = expenses.findIndex((e) => e.id === id);
      if (i < 0) return false;
      const [gone] = expenses.splice(i, 1);
      persist();
      if (gone.imageId && !referenced(gone.imageId)) removeImage(gone.imageId);
      return true;
    },

    saveImage(imageId, ext, buffer) {
      fs.writeFileSync(path.join(receiptsDir, `${imageId}.${ext}`), buffer);
    },

    imagePath,
    imageExists: (imageId) => Boolean(imagePath(imageId)),

    /** Delete uploaded images that were scanned but never saved to an expense (older than maxAgeMs). */
    sweepOrphans(maxAgeMs = 24 * 60 * 60 * 1000) {
      let removed = 0;
      for (const name of fs.readdirSync(receiptsDir)) {
        const m = /^(rc_[a-f0-9]{16})\.(jpg|png|webp)$/.exec(name);
        if (!m || referenced(m[1])) continue;
        const p = path.join(receiptsDir, name);
        if (Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) {
          fs.rmSync(p, { force: true });
          removed += 1;
        }
      }
      return removed;
    },

    /** Delete everything (used by tests). */
    clear() {
      expenses = [];
      persist();
      for (const name of fs.readdirSync(receiptsDir)) fs.rmSync(path.join(receiptsDir, name), { force: true });
    },

    totalSpend: () => round2(expenses.reduce((s, e) => s + e.total, 0)),
  };
}
