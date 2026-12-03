// The bundled sample receipts (docs/samples/*.png) that power the "Try a sample receipt" gallery.
// Each file is drawn to match one demo fixture (see demo.js), so demo extraction is coherent for them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURES, sha256 } from './demo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SAMPLES_DIR = process.env.SAMPLES_DIR || path.resolve(here, '../docs/samples');

export const SAMPLES = FIXTURES.map((f) => ({
  id: f.id,
  file: `receipt-${f.id}.png`,
  merchant: f.merchant,
  category: f.category,
  total: f.printedTotal ?? f.total,
  date: f.date,
}));

export const samplePath = (id) => {
  const s = SAMPLES.find((x) => x.id === id);
  return s ? path.join(SAMPLES_DIR, s.file) : null;
};

let digestCache;
/** Map of sha256 hex -> fixture id for every sample image that exists on disk. */
export function sampleDigests() {
  if (digestCache) return digestCache;
  const map = new Map();
  for (const s of SAMPLES) {
    try {
      map.set(sha256(fs.readFileSync(path.join(SAMPLES_DIR, s.file))).toString('hex'), s.id);
    } catch {
      /* sample images are optional; filename / hash matching still works */
    }
  }
  return (digestCache = map);
}
