'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { api, errorMessage, type QuickReply } from '../../client';
import Loader from '../../../components/loader';

export default function QuickRepliesPage() {
  const [replies, setReplies] = useState<QuickReply[]>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api<QuickReply[]>('quick-replies', 'GET', undefined, controller.signal)
      .then(setReplies)
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const reply = await api<QuickReply>('quick-replies', 'POST', Object.fromEntries(new FormData(form)));
      setReplies(previous => [...(previous ?? []), reply].sort((a, b) => a.shortcut.localeCompare(b.shortcut)));
      form.reset();
      setStatus(`Saved ${reply.shortcut}`);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return <div className="page">
    <header className="page-heading"><h1>Quick Replies</h1><p>Add shared reply shortcuts for your team.</p></header>
    <form className="quick-reply-form" onSubmit={create}>
      <label>Shortcut<input name="shortcut" placeholder="/tracking" maxLength={32} required /></label>
      <label>Label<input name="label" placeholder="Order tracking" maxLength={80} required /></label>
      <label>Message<textarea name="body" rows={3} maxLength={4096} required /></label>
      <button disabled={saving || !replies}>{saving ? 'Saving…' : 'Add quick reply'}</button>
      {status && <p role="status">{status}</p>}
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {replies ? <section className="quick-reply-list" aria-label="Saved quick replies">
      {replies.map(reply => <article key={reply.shortcut}>
        <h2><code>{reply.shortcut}</code> {reply.label}</h2>
        <p>{reply.body}</p>
      </article>)}
    </section> : !error && <Loader label="Loading quick replies…" />}
  </div>;
}
