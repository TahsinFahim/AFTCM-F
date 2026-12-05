'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { api, errorMessage, initials, WorkspaceUser, type Chat } from '../../client';
import Loader from '../../loader';
import VoiceRecorder, { maxAttachmentBytes } from './voice-recorder';

type Attachment = { kind: 'image' | 'document' | 'video'; filename?: string | null; available: boolean };
type Message = { id: string; incoming: boolean; body: string; status: string; createdAt: string; audioAvailable?: boolean; attachment?: Attachment; sender?: { name: string } };
const attachmentLabels = { image: 'Image', document: 'File', video: 'Video' };
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const attachmentMimes: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4'
};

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

function AttachmentPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  if (!url) return null;
  if (file.type.startsWith('image/')) return <img src={url} alt="Selected attachment preview" />;
  if (file.type.startsWith('audio/')) return <audio src={url} aria-label="Selected audio preview" controls />;
  if (file.type.startsWith('video/')) return <video src={url} aria-label="Selected video preview" controls preload="metadata" />;
  return null;
}

function IncomingMedia({ id, attachment, body }: { id: string; attachment: Attachment; body: string }) {
  const [failed, setFailed] = useState(false);
  const preview = useRef<HTMLDialogElement>(null);
  const url = '/inbox-api/messages/' + encodeURIComponent(id) + '/attachment';
  const { kind, filename, available } = attachment;
  const label = attachmentLabels[kind];
  return <div className="incoming-media">
    {!available || failed ? <span role="status">{filename || label} unavailable</span> :
      kind === 'image' ? <>
        <button className="image-preview-trigger" type="button" aria-label="Open full-size image" aria-haspopup="dialog"
          onClick={() => preview.current?.showModal()}>
          <img src={url} alt="Image shared in this conversation" loading="lazy" onError={() => setFailed(true)} />
        </button>
        <dialog className="image-preview-dialog" ref={preview} aria-label="Full-size image"
          onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
          <div className="image-preview-panel">
            <button type="button" className="secondary" autoFocus onClick={() => preview.current?.close()}>Close</button>
            <img src={url} alt="Full-size image shared in this conversation" loading="lazy" />
          </div>
        </dialog>
      </> : kind === 'video' ? <video src={url} aria-label="Video shared in this conversation" controls preload="none" onError={() => setFailed(true)} /> :
        <a className="action-link" href={url} download={filename || 'Attachment'}>Download {filename || 'file'}</a>}
    {body !== `[${kind}]` && <div>{body}</div>}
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
  const [attachment, setAttachment] = useState<{ contact: string; file: File; id: string; recorded?: boolean; voice?: boolean }>();
  const [recording, setRecording] = useState(false);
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
  const picked = attachment?.contact === contact ? attachment : undefined;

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
    if (sending || recording || !canReply || (!picked && !reply.trim())) return;
    setSending(true);
    setSendError({ contact, message: '' });
    if (picked) {
      try {
        const payload = new FormData();
        payload.set('id', picked.id);
        payload.set('file', picked.file);
        if (picked.voice) payload.set('voice', 'true');
        const result = await api<{ status: string }>('chats/' + encodeURIComponent(contact) + '/attachment', 'POST', payload);
        if (result.status === 'failed') {
          const id = crypto.randomUUID();
          setAttachment(current => current?.id === picked.id ? { ...current, id } : current);
          setSendError({ contact, message: 'WhatsApp could not send this file. You can try again.' });
          return;
        }
        setAttachment(current => current?.id === picked.id ? undefined : current);
      } catch (failure) {
        setSendError({ contact, message: errorMessage(failure) });
      } finally { setSending(false); }
      return;
    }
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
              {message.attachment ? <IncomingMedia id={message.id} attachment={message.attachment} body={message.body} /> :
                message.audioAvailable || (message.incoming && message.body === '[audio]')
                ? <VoiceMessage id={message.id} available={message.audioAvailable} />
                : <div>{message.body}</div>}
              <small>{[message.sender?.name, timeFormat.format(timestamp), !message.incoming && message.status].filter(Boolean).join(' · ')}</small>
            </article>
          </div>;
        })}
      </div>
      <form className="composer" onSubmit={send}>
        <div className="composer-fields">
          {picked ? <div className="attachment-preview">
            <div><strong>{picked.recorded ? 'Voice recording' : picked.file.name}</strong><small>{(picked.file.size / 1_000_000).toFixed(2)} MB</small></div>
            <button type="button" className="secondary" disabled={sending} onClick={() => setAttachment(undefined)}>Remove</button>
            <AttachmentPreview key={picked.id} file={picked.file} />
          </div> : <label><span className="sr-only">Reply</span><textarea placeholder="Write a reply…" rows={1} value={reply} maxLength={4096} disabled={!canReply || sending || recording} onChange={event => setDraft({ contact, text: event.target.value })} /></label>}
          {!picked && <div className="composer-tools"><label className="attachment-picker">
            <input className="sr-only" type="file" disabled={!canReply || sending || recording}
              accept={Object.keys(attachmentMimes).map(ext => '.' + ext).join(',')} onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                const extension = file.name.split('.').at(-1)?.toLowerCase() ?? '';
                const type = attachmentMimes[extension];
                if (!type || !file.size || file.size > maxAttachmentBytes) {
                  setSendError({ contact, message: 'Choose a JPG, PNG, PDF, MP3, OGG, M4A or MP4 file up to 4 MB.' });
                  return;
                }
                setSendError({ contact, message: '' });
                setAttachment({ contact, id: crypto.randomUUID(), file: new File([file], file.name, { type }) });
              }} />
            <span>Attach file</span>
          </label>
            <VoiceRecorder key={contact} disabled={!canReply || sending} onBusy={setRecording}
              onError={message => setSendError({ contact, message })}
              onFile={(file, voice) => setAttachment({ contact, file, id: crypto.randomUUID(), recorded: true, voice })} />
          </div>}
        </div>
        <button disabled={!canReply || sending || recording || (!picked && !reply.trim())}>
          {sending ? <Loader label="Sending…" variant="inline" /> : picked?.recorded ? 'Send voice' : picked ? 'Send file' : 'Send reply'}
        </button>
        {threadLoaded && !canReply && <small>A new customer message opens the 24-hour reply window.</small>}
        {sendError.contact === contact && sendError.message && <small className="error" role="alert">{sendError.message}</small>}
      </form>
    </section> : <section className="empty"><div><h2>No conversation selected</h2><p>Select a conversation to read messages and reply.</p></div></section>}
  </div>;
}

export default function InboxPage() {
  return <Suspense fallback={<Loader label="Loading inbox…" />}><Inbox /></Suspense>;
}
