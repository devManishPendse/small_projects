import React, { useRef } from 'react';
import { IconUpload, IconSpark, IconQuote, IconFile, IconSend, IconAlert } from './Icons.jsx';

/** Shown when no document is selected: a big drop target, the sample button and a 3-step explainer. */
export default function Welcome({ onFiles, onSample, upload, onRetryUpload, onDismissUploadError }) {
  const inputRef = useRef(null);
  const busy = upload.status === 'uploading' || upload.status === 'processing';

  return (
    <div className="welcome">
      <div className="welcome-card">
        <p className="eyebrow">Chat with your PDF</p>
        <h1>Ask anything. Get answers you can check.</h1>
        <p className="lead">
          Upload a PDF and ask questions in plain English. DocTalk answers only from your document and shows the exact passage, with page numbers, behind every claim.
        </p>

        <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden aria-label="Choose a PDF to upload" onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} />
        <button
          type="button"
          className="big-drop"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? (
            <>
              <span className="spinner lg" aria-hidden="true" />
              <strong role="status">{upload.status === 'uploading' ? 'Uploading' : 'Reading the PDF'} {upload.name}…</strong>
            </>
          ) : (
            <>
              <span className="drop-ico"><IconUpload size={26} /></span>
              <strong>Drag and drop a PDF here</strong>
              <span>or <u>browse your files</u> · up to 20 MB</span>
            </>
          )}
        </button>

        {upload.error && (
          <div className="notice error" role="alert">
            <IconAlert size={18} />
            <div>
              <strong>Couldn't use that file</strong>
              <p>{upload.error}</p>
              <div className="notice-actions">
                {upload.file && <button type="button" className="link" onClick={onRetryUpload}>Try again</button>}
                <button type="button" className="link" onClick={onDismissUploadError}>Dismiss</button>
              </div>
            </div>
          </div>
        )}

        <div className="or"><span>or</span></div>
        <button type="button" className="btn secondary lg" onClick={onSample} disabled={busy}>
          <IconSpark size={18} /> Try the sample PDF
        </button>
        <p className="fine center">A fictional 6-page Remote Work Policy, so you can see DocTalk in action in one click.</p>

        <ol className="steps">
          <li><span className="step-ico"><IconFile size={18} /></span><div><strong>1. Upload</strong><p>Text is extracted page by page and indexed on the server.</p></div></li>
          <li><span className="step-ico"><IconSend size={18} /></span><div><strong>2. Ask</strong><p>The most relevant passages are retrieved with BM25 search.</p></div></li>
          <li><span className="step-ico"><IconQuote size={18} /></span><div><strong>3. Verify</strong><p>Click a numbered citation to see the quote and jump to its page.</p></div></li>
        </ol>
      </div>
    </div>
  );
}
