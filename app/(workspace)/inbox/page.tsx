'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useRef, useState } from 'react';
import { api, errorMessage, initials, type Chat } from '../../client';

type Message = { id: string; incoming: boolean; body: string; status: string; createdAt: string; sender?: { name: string } };

function Inbox() {
  const contact = useSearchParams().get('contact') ?? '';
  const [chats, setChats] = useState<Chat[]>();
  const [thread, setThread] = useState<{ contact: string; messages: Message[] }>();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState({ contact: '', text: '' });
  const [sending, setSending] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [sendError, setSendError] = useState({ contact: '', message: '' });
  const viewport = useRef<HTMLDivElement>(null);
  const pendingReply = useRef<{ contact: string; text: string; id: string } | null>(null);
  const threadLoaded = thread?.contact === contact;
  const messages = threadLoaded ? thread.messages : [];
  const latestIncoming = messages.findLast(message => message.incoming);
  const canReply = Boolean(latestIncoming && Date.now() - Date.parse(latestIncoming.createdAt) < 86_400_000);
  const selected = chats?.find(chat => chat.contact === contact);
  const filtered = chats?.filter(chat => `${chat.contactName ?? ''} ${chat.contact} ${chat.body}`.toLowerCase().includes(search.trim().toLowerCase()));
  const lastMessageId = messages.at(-1)?.id;
  const reply = draft.contact === contact ? draft.text : '';

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [list, latest] = await Promise.all([
          api<Chat[]>('chats', 'GET', undefined, controller.signal),
          contact ? api<Message[]>('chats/' + encodeURIComponent(contact), 'GET', undefined, controller.signal) : Promise.resolve([])
        ]);
        if (controller.signal.aborted) return;
        setChats(list);
        setThread({ contact, messages: latest });
        setRefreshError('');
      } catch (failure) {
        if (!controller.signal.aborted) setRefreshError(errorMessage(failure));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 3500);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [contact, sending]);

  useEffect(() => {
    viewport.current?.scrollTo(0, viewport.current.scrollHeight);
  }, [contact, lastMessageId]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !canReply || !reply.trim()) return;
    setSending(true);
    setSendError({ contact, message: '' });
    const previous = pendingReply.current;
    const id = previous?.contact === contact && previous.text === reply ? previous.id : crypto.randomUUID();
    pendingReply.current = { contact, text: reply, id };
    try {
      await api('chats/' + encodeURIComponent(contact), 'POST', { id, text: reply });
      pendingReply.current = null;
      setDraft(current => current.contact === contact ? { contact, text: '' } : current);
    } catch (failure) {
      setSendError({ contact, message: errorMessage(failure) });
    } finally { setSending(false); }
  }

  return <div className={contact ? 'inbox has-contact' : 'inbox'}>
    <aside className="conversation-list">
      <header><h1>Inbox</h1><input type="search" aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={event => setSearch(event.target.value)} /></header>
      <ul>{filtered?.map(chat => <li key={chat.contact}>
        <Link href={'/inbox?contact=' + encodeURIComponent(chat.contact)} scroll={false} aria-current={contact === chat.contact ? 'true' : undefined}>
          <span className="avatar" aria-hidden="true">{initials(chat.contactName || chat.contact).slice(0, 2)}</span>
          <span className="conversation-preview"><strong>{chat.contactName || chat.contact}</strong><small>{chat.body}</small></span>
        </Link>
      </li>)}</ul>
      {refreshError && <p className="error list-status" role="alert">{refreshError}</p>}
      {!refreshError && !filtered?.length && <p className="muted list-status" role="status">{!chats ? 'Loading conversations…' : search ? 'No matching conversations.' : 'No conversations yet.'}</p>}
    </aside>
    {contact ? <section className="chat" aria-label="Conversation">
      <header>
        <Link className="back-link" href="/inbox">Back to inbox</Link>
        <div><h2>{selected?.contactName || contact}</h2>{selected?.contactName && <small>{contact}</small>}</div>
      </header>
      <div className="messages" ref={viewport}>
        {!threadLoaded && <p role="status">{refreshError || 'Loading conversation…'}</p>}
        {threadLoaded && !messages.length && <p className="muted">No messages available.</p>}
        {messages.map(message => <article className={message.incoming ? 'incoming' : 'outgoing'} key={message.id}>
          <div>{message.body}</div>
          <small>{[message.sender?.name, new Date(message.createdAt).toLocaleString(), !message.incoming && message.status].filter(Boolean).join(' · ')}</small>
        </article>)}
      </div>
      <form className="composer" onSubmit={send}>
        <label>Reply<textarea value={reply} maxLength={4096} disabled={!canReply || sending} onChange={event => setDraft({ contact, text: event.target.value })} /></label>
        <button disabled={!canReply || sending || !reply.trim()}>{sending ? 'Sending…' : 'Send reply'}</button>
        {threadLoaded && !canReply && <small>A new customer message opens the 24-hour text reply window.</small>}
        {sendError.contact === contact && sendError.message && <small className="error" role="alert">{sendError.message}</small>}
      </form>
    </section> : <section className="empty"><div><h2>No conversation selected</h2><p>Select a conversation to read messages and reply.</p></div></section>}
  </div>;
}

export default function InboxPage() {
  return <Suspense fallback={<p className="page" role="status">Loading inbox…</p>}><Inbox /></Suspense>;
}
