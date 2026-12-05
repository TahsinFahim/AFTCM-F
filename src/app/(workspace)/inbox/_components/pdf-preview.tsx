'use client';

import { useRef, useState } from 'react';

export default function PdfPreview({ url, filename }: { url: string; filename: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  return <>
    <button type="button" className="secondary pdf-open" aria-haspopup="dialog" onClick={() => {
      dialog.current?.showModal();
      setOpen(true);
    }}>{filename}</button>
    <dialog className="pdf-preview-dialog" ref={dialog} aria-label={`PDF preview: ${filename}`}
      onClose={() => setOpen(false)} onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
      <div className="pdf-preview-panel">
        <div className="pdf-preview-bar">
          <strong title={filename}>{filename}</strong>
          <a className="action-link" href={url} download={filename}>Download</a>
          <button type="button" className="secondary" autoFocus onClick={() => dialog.current?.close()}>Close</button>
        </div>
        {open && <iframe title={`PDF viewer: ${filename}`} src={url + '?preview=pdf'} />}
      </div>
    </dialog>
  </>;
}
