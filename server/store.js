// Document store: one folder per document under server/data/documents/<id>/
//   original.pdf  - the uploaded file, exactly as received
//   doc.json      - extracted pages, chunks and metadata
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Bm25Index } from './bm25.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ID_RE = /^[a-f0-9]{12}$/;

export function createStore(dataDir = process.env.DATA_DIR || path.join(here, 'data')) {
  const root = path.join(dataDir, 'documents');
  fs.mkdirSync(root, { recursive: true });
  const cache = new Map(); // id -> { doc, index }

  const dirOf = (id) => path.join(root, id);

  function load(id) {
    if (!ID_RE.test(id)) return null;
    if (cache.has(id)) return cache.get(id);
    try {
      const doc = JSON.parse(fs.readFileSync(path.join(dirOf(id), 'doc.json'), 'utf8'));
      const entry = { doc, index: new Bm25Index(doc.chunks) };
      cache.set(id, entry);
      return entry;
    } catch {
      return null;
    }
  }

  const summary = (doc) => {
    const { pages, chunks, ...meta } = doc;
    return meta;
  };

  return {
    root,
    /** Saves a new document (or returns the existing one for an identical file). */
    add({ buffer, name, pages, pageCount, charCount, chunks, info }) {
      const hash = crypto.createHash('sha256').update(buffer).digest('hex');
      const existing = this.list().find((d) => d.hash === hash);
      if (existing) return { doc: existing, duplicate: true };
      const id = crypto.randomBytes(6).toString('hex');
      const doc = {
        id,
        name,
        hash,
        size: buffer.length,
        pageCount,
        charCount,
        chunkCount: chunks.length,
        title: typeof info?.Title === 'string' ? info.Title.slice(0, 200) : '',
        createdAt: new Date().toISOString(),
        suggestions: null,
        pages,
        chunks,
      };
      fs.mkdirSync(dirOf(id), { recursive: true });
      fs.writeFileSync(path.join(dirOf(id), 'original.pdf'), buffer);
      fs.writeFileSync(path.join(dirOf(id), 'doc.json'), JSON.stringify(doc));
      cache.set(id, { doc, index: new Bm25Index(chunks) });
      return { doc: summary(doc), duplicate: false };
    },
    /** Newest first, metadata only. */
    list() {
      let ids = [];
      try {
        ids = fs.readdirSync(root).filter((n) => ID_RE.test(n));
      } catch { /* empty */ }
      return ids
        .map((id) => load(id))
        .filter(Boolean)
        .map((e) => summary(e.doc))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    get(id) {
      return load(id)?.doc ?? null;
    },
    index(id) {
      return load(id)?.index ?? null;
    },
    filePath(id) {
      return load(id) ? path.join(dirOf(id), 'original.pdf') : null;
    },
    setSuggestions(id, suggestions) {
      const entry = load(id);
      if (!entry) return;
      entry.doc.suggestions = suggestions;
      fs.writeFileSync(path.join(dirOf(id), 'doc.json'), JSON.stringify(entry.doc));
    },
    remove(id) {
      if (!load(id)) return false;
      cache.delete(id);
      fs.rmSync(dirOf(id), { recursive: true, force: true });
      return true;
    },
  };
}
