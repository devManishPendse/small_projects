import { useRef, useState } from 'react';
import { IconUpload, IconCamera } from './icons.jsx';

/** Drag-and-drop / click / mobile-camera picker for one or many receipt images. */
export default function Dropzone({ onFiles, compact = false }) {
  const fileInput = useRef(null);
  const cameraInput = useRef(null);
  const [over, setOver] = useState(false);

  const handle = (e) => {
    if (e.target.files?.length) onFiles(e.target.files);
    e.target.value = ''; // allow picking the same file again
  };

  return (
    <div
      className={`dropzone ${compact ? 'dropzone-compact' : ''} ${over ? 'is-over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files); }}
      onClick={(e) => { if (e.target === e.currentTarget || e.target.closest('.dz-text')) fileInput.current?.click(); }}
    >
      <div className="dz-icon" aria-hidden="true"><IconUpload size={compact ? 22 : 30} /></div>
      <div className="dz-text">
        <p className="dz-title">{compact ? 'Add more receipts' : 'Drop receipt photos here'}</p>
        <p className="dz-sub">{compact ? 'Or drop files anywhere on this page' : 'JPG, PNG or WebP · up to 8 MB each · several at once is fine'}</p>
      </div>
      <div className="dz-actions">
        <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()}><IconUpload size={18} /> Choose images</button>
        <button type="button" className="btn" onClick={() => cameraInput.current?.click()}><IconCamera size={18} /> Take photo</button>
      </div>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={handle} aria-label="Choose receipt images" tabIndex={-1} />
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={handle} aria-label="Take a photo of a receipt" tabIndex={-1} />
    </div>
  );
}
