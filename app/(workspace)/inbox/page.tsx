'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { api, errorMessage, initials, WorkspaceUser, type Chat } from '../../client';
import Loader from '../../loader';

type Message = { id: string; incoming: boolean; body: string; status: string; createdAt: string; audioAvailable?: boolean; sender?: { name: string } };
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function activityLabel(value: string) {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString() ? timeFormat.format(date) : dateFormat.format(date);
}

function readSeenMessages(key: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; }
  catch { return {}; }
}

function VoiceMessage({ id, available }: { id: string; available?: boolean }) {
  const [failed, setFailed] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  if (!available) return <div>Audio unavailable</div>;
  return <div className="voice-message">
    <audio ref={player} aria-label="Voice message" controls preload="none"
      src={'/inbox-api/messages/' + encodeURIComponent(id) + '/audio'} onError={() => setFailed(true)} onPlaying={() => setFailed(false)} />
    {failed && <div className="voice-error">
      <small role="status">Audio could not be loaded.</small>
      <button type="button" className="secondary" onClick={() => {
        player.current?.load();
        void player.current?.play().catch(() => setFailed(true));
      }}>Retry audio</button>
    </div>}
  </div>;
}

function Inbox() {
  const user = useContext(WorkspaceUser);
  const seenKey = 'onehaatbd:seen:' + user?.id;
  const contact = useSearchParams().get('contact') ?? '';
  const [seen, setSeen] = useState<Record<string, string>>({});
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
  const incomingId = latestIncoming?.id;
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

  useEffect(() => {
    setSeen(readSeenMessages(seenKey));
    function sync(event: StorageEvent) {
      if (event.key === seenKey) setSeen(readSeenMessages(seenKey));
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [seenKey]);

  useEffect(() => {
    if (!contact || !incomingId) return;
    function markSeen() {
      if (document.visibilityState !== 'visible') return;
      const saved = readSeenMessages(seenKey);
      if (saved[contact] === incomingId) return;
      const updated = { ...saved, [contact]: incomingId };
      try { localStorage.setItem(seenKey, JSON.stringify(updated)); } catch { /* In-memory state still works. */ }
      setSeen(previous => ({ ...previous, ...updated }));
    }
    markSeen();
    document.addEventListener('visibilitychange', markSeen);
    return () => document.removeEventListener('visibilitychange', markSeen);
  }, [contact, incomingId, seenKey]);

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
      <header><div className="inbox-title"><h1>Inbox</h1>{chats && <span aria-label={chats.length + ' conversations'}>{chats.length}</span>}</div>
        <input type="search" aria-label="Search conversations" placeholder="Search by name, number or message" value={search} onChange={event => setSearch(event.target.value)} /></header>
      <ul>{filtered?.map(chat => {
        const unread = Boolean(chat.latestIncomingId && chat.latestIncomingId !== seen[chat.contact]);
        return <li key={chat.contact}>
        <Link href={'/inbox?contact=' + encodeURIComponent(chat.contact)} scroll={false} aria-current={contact === chat.contact ? 'true' : undefined} className={unread ? 'unread' : undefined}>
          <span className="avatar" aria-hidden="true">{initials(chat.contactName || chat.contact).slice(0, 2)}</span>
          <span className="conversation-preview"><span className="conversation-summary"><span className="conversation-name">{chat.contactName || chat.contact}{unread && <span className="sr-only">, unread</span>}</span>
            <time dateTime={chat.createdAt}>{activityLabel(chat.createdAt)}</time></span><small>{chat.body}</small></span>
        </Link>
      </li>;
      })}</ul>
      {refreshError && <p className="error list-status" role="alert">{refreshError}</p>}
      {!refreshError && (!chats ? <Loader label="Loading conversations…" /> :
        !filtered?.length && <p className="muted list-status" role="status">{search ? 'No matching conversations.' : 'No conversations yet.'}</p>)}
    </aside>
    {contact ? <section className="chat" aria-label="Conversation">
      <header>
        <Link className="back-link" href="/inbox">Back to inbox</Link>
        <span className="avatar chat-avatar" aria-hidden="true">{initials(selected?.contactName || contact)}</span>
        <div><h2>{selected?.contactName || contact}</h2>{selected?.contactName && <small>{contact}</small>}</div>
      </header>
      <div className="messages" ref={viewport}>
        {!threadLoaded && !refreshError && <Loader label="Loading conversation…" />}
        {threadLoaded && !messages.length && <p className="muted">No messages available.</p>}
        {messages.map((message, index) => {
          const timestamp = new Date(message.createdAt);
          const isNewDay = index === 0 || timestamp.toDateString() !== new Date(messages[index - 1].createdAt).toDateString();
          return <div className="message-row" key={message.id}>
            {isNewDay && <div className="message-date">{timestamp.toDateString() === new Date().toDateString() ? 'Today' : dateFormat.format(timestamp)}</div>}
            <article className={message.incoming ? 'incoming' : 'outgoing'}>
              {message.audioAvailable || (message.incoming && message.body === '[audio]')
                ? <VoiceMessage id={message.id} available={message.audioAvailable} />
                : <div>{message.body}</div>}
              <small>{[message.sender?.name, timeFormat.format(timestamp), !message.incoming && message.status].filter(Boolean).join(' · ')}</small>
            </article>
          </div>;
        })}
      </div>
      <form className="composer" onSubmit={send}>
        <label><span className="sr-only">Reply</span><textarea placeholder="Write a reply…" rows={1} value={reply} maxLength={4096} disabled={!canReply || sending} onChange={event => setDraft({ contact, text: event.target.value })} /></label>
        <button disabled={!canReply || sending || !reply.trim()}>{sending ? <Loader label="Sending…" variant="inline" /> : 'Send reply'}</button>
        {threadLoaded && !canReply && <small>A new customer message opens the 24-hour text reply window.</small>}
        {sendError.contact === contact && sendError.message && <small className="error" role="alert">{sendError.message}</small>}
      </form>
    </section> : <section className="empty"><div><h2>No conversation selected</h2><p>Select a conversation to read messages and reply.</p></div></section>}
  </div>;
}

export default function InboxPage() {
  return <Suspense fallback={<Loader label="Loading inbox…" />}><Inbox /></Suspense>;
}
