import { useRef, useState } from 'react';
import Dropzone from './Dropzone.jsx';
import SampleGallery from './SampleGallery.jsx';
import ImageViewer from './ImageViewer.jsx';
import ReceiptEditor from './ReceiptEditor.jsx';
import { IconAlert, IconCheck, IconEdit, IconRefresh, IconTrash, IconUpload, IconX, IconFile } from './icons.jsx';
import { fmtMoney } from '../lib/money.js';
import { fmtBytes } from '../lib/image.js';

const STATUS_LABEL = { queued: 'Waiting', scanning: 'Reading…', ready: 'Review', saved: 'Saved', error: 'Failed' };

function QueueStrip({ q }) {
  const { queue, activeId, setActiveId, remove } = q;
  return (
    <ul className="queue" aria-label="Receipts in this session">
      {queue.map((it, n) => (
        <li key={it.id} className={`queue-item ${it.id === activeId ? 'is-active' : ''} status-${it.status}`}>
          <button type="button" className="queue-btn" onClick={() => setActiveId(it.id)} aria-current={it.id === activeId ? 'true' : undefined}>
            <span className="queue-thumb">
              {it.previewUrl ? <img src={it.previewUrl} alt="" /> : <IconEdit size={18} />}
              {it.status === 'scanning' && <span className="spinner spinner-over" aria-hidden="true" />}
              {it.status === 'saved' && <span className="queue-badge badge-ok" aria-hidden="true"><IconCheck size={12} /></span>}
              {it.status === 'error' && <span className="queue-badge badge-bad" aria-hidden="true"><IconAlert size={12} /></span>}
            </span>
            <span className="queue-text">
              <span className="queue-name">{it.draft?.merchant || (it.scan?.mode === 'manual' ? 'Manual entry' : it.name)}</span>
              <span className="queue-status">{STATUS_LABEL[it.status]}{it.draft && it.status !== 'saved' ? ` · ${fmtMoney(it.draft.total, it.draft.currency)}` : ''}</span>
            </span>
          </button>
          <button type="button" className="icon-btn queue-remove" onClick={() => remove(it.id)} aria-label={`Remove receipt ${n + 1} from the list`}><IconX size={14} /></button>
        </li>
      ))}
    </ul>
  );
}

function EditorSkeleton({ message }) {
  return (
    <div className="editor-skeleton" aria-busy="true" aria-live="polite">
      <p className="skeleton-msg"><span className="spinner" aria-hidden="true" /> {message}</p>
      <div className="skeleton sk-row" /><div className="sk-grid"><div className="skeleton sk-row" /><div className="skeleton sk-row" /></div>
      <div className="skeleton sk-block" /><div className="skeleton sk-row" /><div className="skeleton sk-row" />
    </div>
  );
}

function Workspace({ q, item, goExpenses }) {
  const { retry, remove, setDraft, reset, save } = q;
  const p = item.prepared;
  const pending = item.status === 'queued' || item.status === 'scanning';

  return (
    <div className="workspace">
      <section className="panel panel-viewer" aria-label="Receipt image">
        <header className="panel-head">
          <h2>Receipt</h2>
          <span className="muted truncate">{item.name}{p ? ` · ${p.width}×${p.height}` : ''}{p?.downscaled ? ` · resized from ${fmtBytes(p.originalBytes)}` : ''}</span>
        </header>
        {item.previewUrl ? (
          <ImageViewer src={item.previewUrl} alt={`Photo of receipt ${item.name}`} scanning={item.status === 'scanning'} />
        ) : (
          <div className="manual-note"><IconFile size={28} /><p><strong>Manual entry</strong></p><p className="muted">No photo attached. Fill in the form on the right and save it like any other expense.</p></div>
        )}
      </section>

      <section className="panel panel-editor" aria-label="Extracted details" aria-live="polite">
        <header className="panel-head">
          <h2>{item.scan?.mode === 'manual' ? 'New expense' : 'Extracted details'}</h2>
          {item.status === 'saved' && <span className="pill pill-ok"><IconCheck size={14} /> Saved</span>}
        </header>

        {pending && <EditorSkeleton message={item.status === 'queued' ? 'Waiting for a free slot…' : 'Reading the receipt…'} />}

        {item.status === 'error' && (
          <div className="state-error" role="alert">
            <IconAlert size={28} />
            <h3>Couldn&apos;t read this receipt</h3>
            <p>{item.error}</p>
            <div className="state-actions">
              {item.errorCode !== 'not_a_receipt' && item.errorCode !== 'image_too_large' && <button type="button" className="btn btn-primary" onClick={() => retry(item.id)}><IconRefresh size={16} /> Try again</button>}
              <button type="button" className="btn" onClick={() => remove(item.id)}><IconTrash size={16} /> Remove</button>
            </div>
          </div>
        )}

        {item.draft && (item.status === 'ready' || item.status === 'saved') && (
          <ReceiptEditor
            draft={item.draft}
            onChange={(d) => setDraft(item.id, d)}
            errors={item.fieldErrors}
            source={item.scan?.mode}
            label={item.scan?.label}
            confidence={item.scan?.mode === 'manual' ? undefined : item.draft.confidence}
            notes={item.draft.notes}
            saved={Boolean(item.savedId)}
            saving={item.saving}
            saveError={item.saveError}
            onSave={() => save(item.id)}
            onReset={item.original ? () => reset(item.id) : undefined}
            onDiscard={() => remove(item.id)}
            discardLabel={item.status === 'saved' ? 'Remove from list' : 'Discard'}
            extraActions={item.status === 'saved' ? <button type="button" className="btn btn-ghost" onClick={goExpenses}>View expenses</button> : null}
          />
        )}
      </section>
    </div>
  );
}

export default function ScanView({ q, samples, samplesLoading, health, goExpenses }) {
  const { queue, activeId, addFiles, addSample, addManual } = q;
  const active = queue.find((i) => i.id === activeId) || queue[0];
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const dragProps = {
    onDragEnter: (e) => { if (hasFiles(e)) { depth.current += 1; setDragging(true); } },
    onDragLeave: (e) => { if (hasFiles(e)) { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDragging(false); } },
    onDragOver: (e) => { if (hasFiles(e)) e.preventDefault(); },
    onDrop: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth.current = 0; setDragging(false);
      if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    },
  };

  return (
    <div className="scan-view" {...dragProps}>
      {dragging && <div className="drop-overlay" aria-hidden="true"><IconUpload size={36} /><p>Drop receipts to scan</p></div>}

      {queue.length === 0 ? (
        <>
          <section className="hero">
            <h1>Turn receipt photos into expenses</h1>
            <p className="lead">Snap or drop a receipt. ReceiptLens reads the merchant, date, line items and totals, you check them side by side with the photo, and one click saves it to your expense table.</p>
            {health?.mode === 'demo' && (
              <p className="demo-note" role="note">
                <strong>Demo mode.</strong> No API key found, so uploads are matched to six built-in sample extractions instead of being read by Claude. Everything else is real.
              </p>
            )}
          </section>
          <Dropzone onFiles={addFiles} />
          <SampleGallery samples={samples} loading={samplesLoading} onPick={addSample} />
          <ol className="steps" aria-label="How it works">
            <li><span className="step-n">1</span><div><strong>Upload</strong><p className="muted">Drop one or many photos, or use your phone camera. Big photos are shrunk in your browser first.</p></div></li>
            <li><span className="step-n">2</span><div><strong>Review</strong><p className="muted">Zoom the photo, edit any field, and let the totals check catch misreads.</p></div></li>
            <li><span className="step-n">3</span><div><strong>Save and export</strong><p className="muted">Filter, chart and export your expenses as CSV or JSON.</p></div></li>
          </ol>
          <p className="manual-link"><button type="button" className="link-btn" onClick={addManual}>or enter an expense manually</button></p>
        </>
      ) : (
        <>
          <div className="scan-top">
            <QueueStrip q={q} />
            <Dropzone onFiles={addFiles} compact />
          </div>
          {active && <Workspace key={active.id} q={q} item={active} goExpenses={goExpenses} />}
          <details className="more-samples">
            <summary>Try another sample receipt</summary>
            <SampleGallery samples={samples} loading={samplesLoading} onPick={addSample} compact />
          </details>
        </>
      )}
    </div>
  );
}
