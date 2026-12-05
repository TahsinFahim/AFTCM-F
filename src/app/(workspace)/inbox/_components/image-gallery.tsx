'use client';

import { useRef, useState } from 'react';

export type GalleryImage = { id: string; available: boolean; caption?: string };

const imageUrl = (id: string) => '/inbox-api/messages/' + encodeURIComponent(id) + '/attachment';

export default function ImageGallery({ images }: { images: GalleryImage[] }) {
  const [activeId, setActiveId] = useState(images[0].id);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const dialog = useRef<HTMLDialogElement>(null);
  const touchStart = useRef<number>(null);
  const index = Math.max(0, images.findIndex(image => image.id === activeId));
  const active = images[index];
  const multiple = images.length > 1;
  const available = (image: GalleryImage) => image.available && !failed.has(image.id);

  function move(delta: number) {
    const next = images[index + delta];
    if (next) setActiveId(next.id);
  }

  function markFailed(id: string) {
    setFailed(current => new Set(current).add(id));
  }

  return <div className={multiple ? 'image-album' : 'image-single'}>
    <div className={multiple ? 'image-album-grid' : undefined}>
      {images.slice(0, multiple ? 4 : 1).map((image, position) => {
        const remaining = position === 3 ? images.length - 4 : 0;
        return <button className="image-preview-trigger" key={image.id} type="button" aria-haspopup="dialog"
          aria-label={remaining ? `Open album, ${images.length} photos` : `Open photo ${position + 1} of ${images.length}`}
          disabled={!multiple && !available(image)}
          onClick={() => { setActiveId(image.id); dialog.current?.showModal(); setOpen(true); }}>
          {available(image) ? <img src={imageUrl(image.id)} alt="" loading="lazy" onError={() => markFailed(image.id)} /> :
            <span className="image-unavailable">Image unavailable</span>}
          {remaining > 0 && <span className="image-album-overflow" aria-hidden="true">+{remaining}</span>}
        </button>;
      })}
    </div>
    <dialog className="image-preview-dialog" ref={dialog} aria-label={multiple ? 'Photo album' : 'Full-size image'} onClose={() => setOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          move(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}>
      <div className="image-preview-panel">
        <button type="button" className="secondary" autoFocus onClick={() => dialog.current?.close()}>Close</button>
        <div className="image-viewer-stage"
          onTouchStart={event => { touchStart.current = event.touches[0]?.clientX ?? null; }}
          onTouchEnd={event => {
            const start = touchStart.current;
            touchStart.current = null;
            if (start === null || !event.changedTouches[0]) return;
            const distance = event.changedTouches[0].clientX - start;
            if (Math.abs(distance) > 45) move(distance > 0 ? -1 : 1);
          }}>
          {available(active) && open
            ? <img key={active.id} src={imageUrl(active.id)} alt={`Photo ${index + 1} of ${images.length}`} onError={() => markFailed(active.id)} />
            : <span className="image-unavailable">Image unavailable</span>}
        </div>
        {active.caption && <p className="image-viewer-caption">{active.caption}</p>}
        {multiple && <div className="image-viewer-controls">
          <button type="button" className="secondary" disabled={index === 0} onClick={() => move(-1)}>Previous</button>
          <span aria-live="polite">{index + 1} / {images.length}</span>
          <button type="button" className="secondary" disabled={index === images.length - 1} onClick={() => move(1)}>Next</button>
        </div>}
      </div>
    </dialog>
  </div>;
}
