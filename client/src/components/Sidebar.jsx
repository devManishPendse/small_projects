import React, { useRef } from 'react';
import { IconUpload, IconFile, IconTrash, IconSpark, IconAlert, IconX } from './Icons.jsx';
import { formatBytes, plural, timeAgo } from '../util.js';

export default function Sidebar({ docs, loading, activeId, onSelect, onDelete, onFiles, onSample, upload, onRetryUpload, onDismissUploadError }) {
  const inputRef = useRef(null);
  const busy = upload.status === 'uploading' || upload.status === 'processing';

  const pick = (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length) onFiles(files);
  };

  return (
    <nav className="sidebar" aria-label="Documents">
      <div className="sidebar-head">
        <h2>Documents</h2>
        {docs.length > 0 && <span className="count" aria-label={plural(docs.length, 'document')}>{docs.length}</span>}
      </div>

      <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={pick} aria-label="Choose a PDF to upload" />

      <button
        type="button"
        className="dropzone"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? (
          <span className="dz-busy" role="status">
            <span className="spinner" aria-hidden="true" />
            <span className="dz-text">
              <strong>{upload.status === 'uploading' ? 'Uploading' : 'Reading the PDF'}…</strong>
              <small>{upload.name}</small>
            </span>
            <span className="progress" aria-hidden="true">
              <span style={{ width: upload.status === 'uploading' ? `${Math.round(upload.progress * 100)}%` : '100%' }} className={upload.status === 'processing' ? 'indeterminate' : ''} />
            </span>
          </span>
        ) : (
          <span className="dz-idle">
            <IconUpload size={20} />
            <span className="dz-text">
              <strong>Drop a PDF or browse</strong>
              <small>Up to 20 MB, text-based PDFs</small>
            </span>
          </span>
        )}
      </button>

      {upload.error && (
        <div className="notice error" role="alert">
          <IconAlert size={18} />
          <div>
            <strong>Upload failed</strong>
            <p>{upload.error}</p>
            <div className="notice-actions">
              {upload.file && <button type="button" className="link" onClick={onRetryUpload}>Try again</button>}
              <button type="button" className="link" onClick={onSample}>Use the sample PDF</button>
            </div>
          </div>
          <button type="button" className="icon-btn small" aria-label="Dismiss error" onClick={onDismissUploadError}><IconX size={14} /></button>
        </div>
      )}

      <div className="doc-list-wrap">
        {loading ? (
          <ul className="doc-list" aria-busy="true" aria-label="Loading documents">
            {[0, 1].map((i) => <li key={i} className="doc-skel"><span className="skeleton" /><span className="skeleton short" /></li>)}
          </ul>
        ) : docs.length === 0 ? (
          <p className="side-empty">No documents yet. Upload one, or start with the sample.</p>
        ) : (
          <ul className="doc-list">
            {docs.map((d) => (
              <li key={d.id} className={d.id === activeId ? 'active' : ''}>
                <button type="button" className="doc-item" aria-current={d.id === activeId ? 'true' : undefined} onClick={() => onSelect(d.id)}>
                  <span className="doc-ico"><IconFile size={18} /></span>
                  <span className="doc-meta">
                    <span className="doc-name" title={d.name}>{d.name}</span>
                    <span className="doc-sub">{plural(d.pageCount, 'page')} · {formatBytes(d.size)} · {timeAgo(d.createdAt)}</span>
                  </span>
                </button>
                <button type="button" className="icon-btn small danger doc-del" aria-label={`Delete ${d.name}`} onClick={() => onDelete(d)}>
                  <IconTrash size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="sidebar-foot">
        <button type="button" className="btn ghost block" onClick={onSample} disabled={busy}>
          <IconSpark size={16} /> Try the sample PDF
        </button>
        <p className="fine">Files stay on the machine running DocTalk.</p>
      </div>
    </nav>
  );
}
