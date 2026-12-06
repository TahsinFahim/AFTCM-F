'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../client';

export type SavedEdit = { id: string; body: string; editedAt: string };

export function MessageEdit({ contact, message, limit, onClose, onSaved }: {
  contact: string;
  message: { id: string; body: string };
  limit: number;
  onClose: () => void;
  onSaved: (edit: SavedEdit) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(message.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canSave = !busy && Boolean(text.trim()) && text.trim() !== message.body;

  useEffect(() => { dialog.current?.showModal(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError('');
    try {
      const edit = await api<SavedEdit>(`chats/${encodeURIComponent(contact)}/edit`, 'PATCH', {
        id: message.id, text, previousText: message.body
      });
      onSaved(edit);
      dialog.current?.close();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <dialog className="assignment-dialog message-edit-dialog" ref={dialog} aria-label="Edit message in inbox"
    onClose={onClose} onCancel={event => { if (busy) event.preventDefault(); }}>
    <form onSubmit={submit}>
      <h2>Edit message in inbox</h2>
      <p>The recipient will still see the text you originally sent.</p>
      <textarea aria-label="Message text" value={text} maxLength={limit} rows={4} autoFocus
        disabled={busy} onChange={event => setText(event.target.value)} />
      {error && <p role="alert">{error}</p>}
      <div className="assignment-dialog-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" disabled={!canSave}>{busy ? 'Saving…' : 'Save edit'}</button>
      </div>
    </form>
  </dialog>;
}
