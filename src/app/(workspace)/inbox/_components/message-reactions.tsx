'use client';

import { useRef, useState } from 'react';
import { api, errorMessage } from '../../../client';

const reactions = [
  ['❤️', 'Love'], ['😂', 'Laugh'], ['😮', 'Wow'], ['😢', 'Sad'], ['😠', 'Angry'], ['👍', 'Like'], ['👎', 'Dislike']
];

export function MessageReactions({ contact, id, page, customer, enabled, onUpdate }: {
  contact: string;
  id: string;
  page?: string | null;
  customer?: string | null;
  enabled: boolean;
  onUpdate: (id: string, emoji: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLDetailsElement>(null);

  async function react(emoji: string | null) {
    setBusy(true);
    setError('');
    try {
      await api(`chats/${encodeURIComponent(contact)}/reaction`, 'PATCH', { id, emoji });
      onUpdate(id, emoji);
      if (picker.current) picker.current.open = false;
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <>
    {(page || customer) && <span className="inbox-reaction-badge">
      {page && <span title="Page reaction" aria-label={`Page reaction ${page}`}>{page}</span>}
      {customer && <span title="Customer reaction" aria-label={`Customer reaction ${customer}`}>{customer}</span>}
    </span>}
    {enabled && <details className="inbox-reaction-picker" ref={picker}>
      <summary className="message-reply" aria-label="React to message" title="React to message">☺</summary>
      <div className="inbox-reaction-options" role="group" aria-label="Choose a reaction">
        {reactions.map(([emoji, label]) => <button type="button" key={label} title={label} aria-label={label}
          aria-pressed={page === emoji} disabled={busy} onClick={() => void react(page === emoji ? null : emoji)}>{emoji}</button>)}
        {page && <button type="button" disabled={busy} onClick={() => void react(null)}>Remove</button>}
      </div>
    </details>}
    {error && <small role="alert">{error}</small>}
  </>;
}
