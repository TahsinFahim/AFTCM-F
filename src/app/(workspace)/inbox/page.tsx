'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageEdit, type SavedEdit } from './_components/message-edit';
import { MessageReactions } from './_components/message-reactions';
import { api, errorMessage, WorkspaceUser, type Chat, type QuickReply } from '../../client';
import Loader from '../../../components/loader';
import { ChannelSelect, contactChannel, contactLabel } from '../../../components/channel-select';
import ChannelBadge from '../../../components/channel-badge';
import VoiceRecorder from './_components/voice-recorder';
import AttachmentPicker from './_components/attachment-picker';
import ChatWorkflowControls from './_components/chat-workflow';
import ImageGallery from './_components/image-gallery';
import PdfPreview from './_components/pdf-preview';
import { pollWhileVisible } from './_hooks/poll-while-visible';

type Attachment = { kind: 'image' | 'document' | 'video'; filename?: string | null; available: boolean; preview?: 'pdf' };
type Quote = { id: string; incoming: boolean; body: string; contactName?: string | null; attachmentFilename?: string | null; sender?: { name: string } | null; nativeQuoteAvailable?: boolean };
type Message = Quote & { status: string; createdAt: string; editedAt?: string | null; whatsappId?: string | null; audioAvailable?: boolean; attachment?: Attachment; replyTo?: Quote | null; attachmentBatchId?: string | null; senderId?: string | null; messengerEditVersion?: number | null; messengerPageReaction?: string | null; messengerCustomerReaction?: string | null };
type AttachmentDraft = { contact: string; files: { id: string; file: File }[]; batchId?: string; recorded?: boolean; voice?: boolean };
const maxAlbumImages = 10;
const incomingAlbumWindow = 10_000;
const albumStatusOrder = ['failed', 'unconfirmed', 'pending', 'accepted', 'sent', 'delivered', 'read'];

function groupMessages(messages: Message[]) {
  const rows: Message[][] = [];
  const outgoingAlbums = new Map<string, Message[]>();
  for (const [index, message] of messages.entries()) {
    if (!message.incoming && message.attachment?.kind === 'image' && message.attachmentBatchId) {
      const key = JSON.stringify([message.senderId, message.attachmentBatchId, new Date(message.createdAt).toDateString()]);
      const album = outgoingAlbums.get(key);
      if (album && album.length < maxAlbumImages) {
        album.push(message);
      } else {
        const next = [message];
        outgoingAlbums.set(key, next);
        rows.push(next);
      }
      continue;
    }
    const row = rows.at(-1);
    const first = row?.[0];
    const sameDay = first && new Date(first.createdAt).toDateString() === new Date(message.createdAt).toDateString();
    if (row && message.incoming && first?.incoming && first.attachment?.kind === 'image' && message.attachment?.kind === 'image' &&
      row.at(-1) === messages[index - 1] && sameDay && !first.replyTo && !message.replyTo &&
      Date.parse(message.createdAt) - Date.parse(first.createdAt) <= incomingAlbumWindow && row.length < maxAlbumImages) {
      row.push(message);
    } else {
      rows.push([message]);
    }
  }
  return rows;
}
const attachmentLabels = { image: 'Image', document: 'File', video: 'Video' };
const deliveryLabels: Record<string, string> = {
  pending: 'Sending', accepted: 'Submitted', sent: 'Sent', delivered: 'Delivered',
  read: 'Read', failed: 'Failed', unconfirmed: 'Delivery unconfirmed'
};
const inboxFilters = ['Mine', 'Unassigned', 'All', 'Unread', 'Resolved', 'All Assigned'] as const;
type InboxFilter = typeof inboxFilters[number];
type Page<T> = { items: T[]; nextCursor: string | null };
type OpenThread = Page<Message> & { chat: Chat };
const threadCacheTtl = 30_000;
const threadCacheSize = 8;
type ConversationPage = Page<Chat> & {
  counts: { mine: number; unassigned: number; all: number; unread: number; assignedUnread: number } | null;
};

function mergePages<T>(first: T[], second: T[], identify: (item: T) => string) {
  const items = new Map(first.map(item => [identify(item), item]));
  for (const item of second) items.set(identify(item), item);
  return [...items.values()];
}

function avatarLetter(name?: string | null) {
  return Array.from(name?.trim() ?? '')[0]?.toLocaleUpperCase() ?? '?';
}
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function activityLabel(value: string) {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString() ? timeFormat.format(date) : dateFormat.format(date);
}

function QuotePreview({ message, contactName }: { message: Quote; contactName?: string }) {
  return <div className="quote-preview">
    <strong>{message.incoming ? message.contactName || contactName || 'Customer' : message.sender?.name || 'Team'}</strong>
    <span>{message.attachmentFilename || message.body}</span>
  </div>;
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

function MessageMedia({ id, attachment, caption }: { id: string; attachment: Attachment; caption?: string }) {
  const [failed, setFailed] = useState(false);
  const url = '/inbox-api/messages/' + encodeURIComponent(id) + '/attachment';
  const { kind, filename, available } = attachment;
  const label = attachmentLabels[kind];
  return <div className="message-media">
    {!available || failed ? <span role="status">{filename || label} unavailable</span> :
      kind === 'image' ? <ImageGallery images={[{ id, available }]} /> :
      kind === 'video' ? <video src={url} aria-label="Video shared in this conversation" controls preload="none" onError={() => setFailed(true)} /> :
        attachment.preview === 'pdf' || /\.pdf$/i.test(filename ?? '') ? <PdfPreview url={url} filename={filename || 'Document.pdf'} /> :
        <a className="action-link" href={url} download={filename || 'Attachment'}>Download {filename || 'file'}</a>}
    {caption && <div>{caption}</div>}
  </div>;
}

function Inbox() {
  const user = useContext(WorkspaceUser);
  const contact = useSearchParams().get('contact') ?? '';
  const [conversations, setConversations] = useState<{ key: string; page: ConversationPage }>();
  const [extraChats, setExtraChats] = useState<{ key: string; page: Page<Chat> }>();
  const [thread, setThread] = useState<OpenThread>();
  const threadCache = useRef(new Map<string, { thread: OpenThread; at: number }>());
  const openTiming = useRef<{ contact: string; started: number }>(null);
  const [olderMessages, setOlderMessages] = useState<{ contact: string; page: Page<Message> }>();
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [paginationError, setPaginationError] = useState<{ key: string; message: string }>();
  const historyAnchor = useRef<{ contact: string; height: number; top: number }>(null);
  const scrolledContact = useRef('');
  const followLatest = useRef(true);
  const chatPageRequest = useRef<AbortController>(null);
  const historyPageRequest = useRef<AbortController>(null);
  const [search, setSearch] = useState('');
  const [listSearch, setListSearch] = useState('');
  const [filter, setFilter] = useState<InboxFilter>('All');
  const [channel, setChannel] = useState('all');
  const [workflowRefresh, setWorkflowRefresh] = useState(0);
  const [chatSearch, setChatSearch] = useState<{ contact: string; value: string }>();
  const [searchResult, setSearchResult] = useState<{ contact: string; term: string; page?: Page<Message>; error?: string }>();
  const [quote, setQuote] = useState<{ contact: string; message: Quote }>();
  const [editing, setEditing] = useState<{ contact: string; message: Message }>();
  const [draft, setDraft] = useState({ contact: '', text: '' });
  const [attachment, setAttachment] = useState<AttachmentDraft>();
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [threadFailure, setThreadFailure] = useState<{ contact: string; message: string }>();
  const [sendError, setSendError] = useState({ contact: '', message: '' });
  const viewport = useRef<HTMLDivElement>(null);
  const pendingReply = useRef<{ contact: string; text: string; id: string; replyToId?: string } | null>(null);
  const markingSeen = useRef(new Set<string>());
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const openedContact = useRef('');
  const cached = threadCache.current.get(contact);
  const verified = thread?.chat.contact === contact;
  const threadError = threadFailure?.contact === contact ? threadFailure.message : '';
  const activeThread = verified ? thread
    : cached && Date.now() - cached.at < threadCacheTtl ? cached.thread : undefined;
  const threadLoaded = Boolean(activeThread);
  const history = olderMessages?.contact === contact ? olderMessages.page : undefined;
  const messages = activeThread ? mergePages(history?.items ?? [], activeThread.items, message => message.id) : [];
  const latestIncoming = messages.findLast(message => message.incoming);
  const isAdmin = Boolean(user?.admin);
  const showAllAssigned = isAdmin && filter === 'All Assigned';
  const conversationKey = new URLSearchParams({
    paged: '1', filter, search: listSearch, channel,
    ...(showAllAssigned ? { scope: 'assigned' } : {})
  }).toString();
  const conversationPage = conversations?.key === conversationKey ? conversations.page : undefined;
  const moreChats = extraChats?.key === conversationKey ? extraChats.page : undefined;
  const filtered = conversationPage ? mergePages(moreChats?.items ?? [], conversationPage.items, chat => chat.contact)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.contact.localeCompare(a.contact)) : undefined;
  const selected = activeThread?.chat;
  const selectedChannel = contactChannel(contact);
  const replyLimit = selectedChannel === 'Instagram' ? 1000 : selectedChannel === 'Messenger' ? 2000 : 4096;
  const selectedLabel = contactLabel(contact, selected?.contactName);
  const lastIncomingAt = selected?.latestIncomingAt ?? latestIncoming?.createdAt;
  const replyWindowOpen = Boolean(lastIncomingAt && Date.now() - Date.parse(lastIncomingAt) < 86_400_000);
  const canManageMessages = Boolean(selected && user && !selected.resolvedAt &&
    (user.admin || selected.assignedToId === user.id));
  const replyAllowed = canManageMessages && replyWindowOpen;
  const canReply = verified && replyAllowed;
  const counts = conversationPage?.counts;
  const unreadChats = counts?.unread ?? 0;
  const assignedUnreadChats = counts?.assignedUnread ?? 0;
  const filterCounts: Partial<Record<InboxFilter, number>> = {
    Mine: counts?.mine ?? 0,
    Unassigned: counts?.unassigned ?? 0,
    All: counts?.all ?? 0,
    Unread: unreadChats
  };
  const lastMessageId = messages.at(-1)?.id;
  const incomingId = latestIncoming?.id;
  const reply = draft.contact === contact ? draft.text : '';
  const picked = attachment?.contact === contact ? attachment : undefined;
  const quoted = quote?.contact === contact ? quote.message : undefined;
  const searchOpen = chatSearch?.contact === contact;
  const [copyStatus, setCopyStatus] = useState<{ contact: string; message: string }>();
  const term = searchOpen ? chatSearch.value.trim() : '';
  const result = searchResult?.contact === contact && searchResult.term === term ? searchResult : undefined;
  const visibleMessages = selected ? (term ? result?.page?.items ?? [] : messages) : [];
  const beforeMessage = term ? result?.page?.nextCursor : history ? history.nextCursor : activeThread?.nextCursor;
  const beforeChat = moreChats ? moreChats.nextCursor : conversationPage?.nextCursor;
  const historyKey = JSON.stringify([contact, term]);

  useEffect(() => {
    const timer = setTimeout(() => setListSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setExtraChats(undefined);
    return () => chatPageRequest.current?.abort();
  }, [conversationKey, workflowRefresh]);
  useEffect(() => {
    setOlderMessages(undefined);
    setThread(current => current?.chat.contact === contact ? current : undefined);
  }, [contact]);
  useEffect(() => () => historyPageRequest.current?.abort(), [historyKey]);

  useEffect(() => pollWhileVisible(async signal => {
    try {
      const page = await api<ConversationPage>('chats?' + conversationKey, 'GET', undefined, signal);
      if (signal.aborted) return;
      setConversations({ key: conversationKey, page });
      setRefreshError('');
    } catch (failure) {
      if (!signal.aborted) setRefreshError(errorMessage(failure));
    }
  }, 3500), [contact, sending, workflowRefresh, conversationKey]);

  useEffect(() => {
    if (openedContact.current !== contact) openedContact.current = '';
    setThreadFailure(undefined);
    if (!contact) return;
    const path = 'chats/' + encodeURIComponent(contact);
    return pollWhileVisible(async signal => {
      try {
        const latest = openedContact.current === contact
          ? await api<OpenThread>(path + '?paged=1&summary=1', 'GET', undefined, signal)
          : await api<OpenThread>(path + '/open', 'POST', {}, signal);
        if (signal.aborted) return;
        openedContact.current = contact;
        const cache = threadCache.current;
        cache.delete(contact);
        cache.set(contact, { thread: latest, at: Date.now() });
        if (cache.size > threadCacheSize) cache.delete(cache.keys().next().value!);
        setThread(latest);
        setThreadFailure(undefined);
      } catch (failure) {
        if (signal.aborted) return;
        threadCache.current.delete(contact);
        openedContact.current = '';
        setThread(undefined);
        setOlderMessages(undefined);
        setThreadFailure({ contact, message: errorMessage(failure) });
      }
    }, 3500);
  }, [contact, sending, workflowRefresh]);

  useLayoutEffect(() => {
    const timing = openTiming.current;
    if (timing?.contact !== contact || !threadLoaded) return;
    performance.measure('inbox-chat-ready', { start: timing.started });
    openTiming.current = null;
  }, [contact, threadLoaded]);

  useEffect(() => {
    if (!term && viewport.current && (scrolledContact.current !== contact || followLatest.current)) {
      viewport.current.scrollTo(0, viewport.current.scrollHeight);
      scrolledContact.current = contact;
      followLatest.current = true;
    }
  }, [contact, lastMessageId, term]);

  useLayoutEffect(() => {
    const anchor = historyAnchor.current;
    if (!anchor || anchor.contact !== contact || !viewport.current) return;
    viewport.current.scrollTop = anchor.top + viewport.current.scrollHeight - anchor.height;
    historyAnchor.current = null;
  }, [contact, olderMessages]);

  useEffect(() => {
    if (!contact || !term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await api<Page<Message>>(`chats/${encodeURIComponent(contact)}?paged=1&q=${encodeURIComponent(term)}`, 'GET', undefined, controller.signal);
        if (!controller.signal.aborted) setSearchResult({ contact, term, page: data });
      } catch (failure) {
        if (!controller.signal.aborted) setSearchResult({ contact, term, error: errorMessage(failure) });
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [contact, term, workflowRefresh]);

  function applyEdit(edit: SavedEdit) {
    const updatePage = (page: Page<Message>) => ({
      ...page,
      items: page.items.map(message => {
        if (message.id === edit.id) return { ...message, ...edit };
        if (message.replyTo?.id === edit.id) return { ...message, replyTo: { ...message.replyTo, body: edit.body } };
        return message;
      })
    });
    threadCache.current.delete(contact);
    setThread(current => current?.chat.contact === contact ? { ...current, ...updatePage(current) } : current);
    setOlderMessages(current => current?.contact === contact ? { ...current, page: updatePage(current.page) } : current);
    setQuote(current => current?.contact === contact && current.message.id === edit.id
      ? { ...current, message: { ...current.message, body: edit.body } } : current);
    setWorkflowRefresh(value => value + 1);
  }

  function applyReaction(id: string, emoji: string | null) {
    const update = (items: Message[]) => items.map(message => message.id === id
      ? { ...message, messengerPageReaction: emoji } : message);
    threadCache.current.delete(contact);
    setThread(current => current?.chat.contact === contact ? { ...current, items: update(current.items) } : current);
    setOlderMessages(current => current?.contact === contact
      ? { ...current, page: { ...current.page, items: update(current.page.items) } } : current);
    setSearchResult(current => current?.contact === contact && current.page
      ? { ...current, page: { ...current.page, items: update(current.page.items) } } : current);
    setWorkflowRefresh(value => value + 1);
  }

  useEffect(() => {
    if (!verified || !contact || !incomingId || !selected?.unreadCount || term) return;
    function markSeen() {
      if (document.visibilityState !== 'visible' || !incomingId || markingSeen.current.has(incomingId)) return;
      markingSeen.current.add(incomingId);
      void api(`chats/${encodeURIComponent(contact)}/seen`, 'POST', { messageId: incomingId })
        .then(() => {
          const clearUnread = (list?: Chat[]) => list?.map(chat => chat.contact === contact && chat.latestIncomingId === incomingId
            ? { ...chat, unreadCount: 0 } : chat);
          setConversations(current => current && {
            ...current, page: {
              ...current.page,
              items: clearUnread(current.page.items) ?? []
            }
          });
          setExtraChats(current => current && { ...current, page: { ...current.page, items: clearUnread(current.page.items) ?? [] } });
          const cachedThread = threadCache.current.get(contact);
          if (cachedThread && cachedThread.thread.chat.latestIncomingId === incomingId) {
            cachedThread.thread = { ...cachedThread.thread, chat: { ...cachedThread.thread.chat, unreadCount: 0 } };
          }
          setThread(current => current?.chat.contact === contact && current.chat.latestIncomingId === incomingId
            ? { ...current, chat: { ...current.chat, unreadCount: 0 } } : current);
        })
        .catch(() => { /* The next inbox refresh retries the read receipt. */ })
        .finally(() => markingSeen.current.delete(incomingId));
    }
    markSeen();
    document.addEventListener('visibilitychange', markSeen);
    return () => document.removeEventListener('visibilitychange', markSeen);
  }, [contact, incomingId, selected, term, verified]);

  async function loadMoreChats() {
    if (!beforeChat || loadingChats) return;
    const controller = new AbortController();
    chatPageRequest.current = controller;
    setLoadingChats(true);
    setPaginationError(undefined);
    try {
      const query = new URLSearchParams(conversationKey);
      query.set('before', beforeChat);
      const page = await api<ConversationPage>('chats?' + query, 'GET', undefined, controller.signal);
      if (controller.signal.aborted) return;
      setExtraChats(current => ({
        key: conversationKey, page: {
          ...page, items: mergePages(current?.key === conversationKey ? current.page.items : [], page.items, chat => chat.contact)
        }
      }));
    } catch (failure) {
      if (!controller.signal.aborted) setPaginationError({ key: conversationKey, message: errorMessage(failure) });
    } finally {
      setLoadingChats(false);
    }
  }

  async function loadOlderMessages() {
    if (!beforeMessage || loadingHistory) return;
    const controller = new AbortController();
    historyPageRequest.current = controller;
    setLoadingHistory(true);
    setPaginationError(undefined);
    try {
      const query = new URLSearchParams({ paged: '1', before: beforeMessage, ...(term ? { q: term } : {}) });
      const page = await api<Page<Message>>(`chats/${encodeURIComponent(contact)}?${query}`, 'GET', undefined, controller.signal);
      if (controller.signal.aborted) return;
      if (term) {
        setSearchResult(current => current?.contact === contact && current.term === term && current.page
          ? { contact, term, page: { ...page, items: mergePages(page.items, current.page.items, message => message.id) } }
          : current);
      } else {
        if (viewport.current) historyAnchor.current = { contact, height: viewport.current.scrollHeight, top: viewport.current.scrollTop };
        setOlderMessages({
          contact, page: {
            ...page, items: mergePages(page.items, messages, message => message.id)
          }
        });
      }
    } catch (failure) {
      if (!controller.signal.aborted) setPaginationError({ key: historyKey, message: errorMessage(failure) });
    } finally {
      setLoadingHistory(false);
    }
  }

  function chooseQuote(message?: Quote) {
    setQuote(message ? { contact, message } : undefined);
    setAttachment(current => current?.contact === contact ? {
      ...current, files: current.files.map(item => ({ ...item, id: crypto.randomUUID() }))
    } : current);
    replyInput.current?.focus({ preventScroll: true });
  }

  const quickRepliesDisabled = !canReply || sending || recording || Boolean(picked);
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [quickRepliesError, setQuickRepliesError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<QuickReply[]>('quick-replies', 'GET', undefined, controller.signal)
      .then(setQuickReplies)
      .catch(() => { if (!controller.signal.aborted) setQuickRepliesError(true); });
    return () => controller.abort();
  }, []);

  function insertQuickReply(value: string) {
    if (!value || quickRepliesDisabled) return;
    const text = reply ? reply + '\n' + value : value;
    if (text.length > replyLimit) {
      setSendError({ contact, message: `This quick reply would exceed ${replyLimit.toLocaleString()} characters.` });
      return;
    }
    setSendError({ contact, message: '' });
    setDraft({ contact, text });
    replyInput.current?.focus({ preventScroll: true });
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || recording || !canReply || (!picked && !reply.trim())) return;
    setSending(true);
    setSendError({ contact, message: '' });
    if (picked) {
      const remaining = [...picked.files];
      try {
        while (remaining.length) {
          const { id, file } = remaining[0];
          const payload = new FormData();
          payload.set('id', id);
          payload.set('file', file);
          if (picked.batchId) payload.set('batchId', picked.batchId);
          if (picked.voice) payload.set('voice', 'true');
          if (quoted) payload.set('replyToId', quoted.id);
          const result = await api<{ status: string }>('chats/' + encodeURIComponent(contact) + '/attachment', 'POST', payload);
          if (result.status === 'failed') {
            remaining[0] = { id: crypto.randomUUID(), file };
            throw new Error(`${selectedChannel} could not send this file. You can try again.`);
          }
          remaining.shift();
        }
        setQuote(current => current?.contact === contact ? undefined : current);
      } catch (failure) {
        const sent = picked.files.length - remaining.length;
        setSendError({ contact, message: sent
          ? `${sent} of ${picked.files.length} photos submitted. ${errorMessage(failure)}` : errorMessage(failure) });
      } finally {
        setAttachment(current => current === picked ? remaining.length ? { ...picked, files: remaining } : undefined : current);
        setSending(false);
      }
      return;
    }
    const previous = pendingReply.current;
    const replyToId = quoted?.id;
    const id = previous?.contact === contact && previous.text === reply && previous.replyToId === replyToId ? previous.id : crypto.randomUUID();
    pendingReply.current = { contact, text: reply, id, replyToId };
    try {
      const result = await api<{ status?: string }>('chats/' + encodeURIComponent(contact), 'POST', { id, text: reply, replyToId });
      if (result.status === 'failed') {
        pendingReply.current = null;
        setWorkflowRefresh(value => value + 1);
        setSendError({ contact, message: `${selectedChannel} rejected this reply. Check the account connection and try again.` });
        return;
      }
      pendingReply.current = null;
      setDraft(current => current.contact === contact ? { contact, text: '' } : current);
      setQuote(current => current?.contact === contact ? undefined : current);
    } catch (failure) {
      setSendError({ contact, message: errorMessage(failure) });
    } finally { setSending(false); }
  }

  return <div className={contact ? 'inbox has-contact' : 'inbox'}>
    <aside className="conversation-list">
      <header className="chat-header">
        <div className="inbox-title"><span className="nav-mark mark-inbox" aria-hidden="true" /><h1>Conversations</h1></div>
        <div className="inbox-filters inbox-filters--primary" role="group" aria-label="Main conversation filters">
          {inboxFilters.slice(0, 3).map(name => <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>
            {name}{counts && ` (${filterCounts[name]})`}
          </button>)}
        </div>
        <div className="conversation-search"><input type="search" aria-label="Search conversations" placeholder="Search by name, phone or message…" value={search} onChange={event => setSearch(event.target.value)} /></div>
        <div className="inbox-filters inbox-filters--secondary" role="group" aria-label="More conversation filters">
          <ChannelSelect value={channel} onChange={setChannel} />
          {inboxFilters.slice(3).filter(name => name !== 'All Assigned' || user?.admin).map(name => <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>
            {name}{name === 'Unread' && unreadChats > 0 && ` (${unreadChats})`}
            {name === 'All Assigned' && assignedUnreadChats > 0 && ` (${assignedUnreadChats})`}
          </button>)}
        </div>
      </header>
      <ul>{filtered?.map(chat => {
        const count = chat.unreadCount ?? 0;
        const unread = count > 0;
        const chatLabel = contactLabel(chat.contact, chat.contactName);
        const channelName = contactChannel(chat.contact);
        return <li key={chat.contact}>
          <Link href={'/inbox?contact=' + encodeURIComponent(chat.contact)} scroll={false} aria-current={contact === chat.contact ? 'true' : undefined} className={unread ? 'unread' : undefined}
            onNavigate={() => {
              if (contact !== chat.contact) openTiming.current = { contact: chat.contact, started: performance.now() };
            }}>
            <span className="avatar contact-avatar" aria-hidden="true">{avatarLetter(chatLabel)}</span>
            <span className="conversation-preview"><span className="conversation-summary"><span className="conversation-name">{chatLabel}{unread && <span className="sr-only">, unread</span>}</span>
              <time dateTime={chat.createdAt}>{activityLabel(chat.createdAt)}</time></span>
              <span className="conversation-summary"><small><ChannelBadge channel={channelName} />{chat.body}</small>
                {unread && <span className="unread-count" aria-label={`${count} unread messages`}>{count > 99 ? '99+' : count}</span>}
              </span>
              {(chat.resolvedAt || (showAllAssigned && chat.assignedToName)) && <small className="conversation-assignment">
                {[showAllAssigned && chat.assignedToName && `Assigned to ${chat.assignedToName}`, chat.resolvedAt && 'Resolved'].filter(Boolean).join(' · ')}
              </small>}
            </span>
          </Link>
        </li>;
      })}</ul>
      {refreshError && <p className="error list-status" role="alert">{refreshError}</p>}
      {beforeChat && <button className="secondary inbox-load-more" disabled={loadingChats} onClick={() => void loadMoreChats()}>
        {loadingChats ? 'Loading…' : 'Load more conversations'}
      </button>}
      {paginationError?.key === conversationKey && <p className="error list-status" role="alert">{paginationError.message}</p>}
      {!refreshError && (!conversationPage ? <Loader label="Loading conversations…" /> :
        !filtered?.length && <p className="muted list-status" role="status">{search || filter !== 'All' ? 'No matching conversations.' : 'No open conversations.'}</p>)}
    </aside>
    {contact ? <section className="chat" aria-label="Conversation">
      <header>
        <Link className="back-link" href="/inbox">Back to inbox</Link>
        <div className="chat-identity">
          <span className="avatar contact-avatar" aria-hidden="true">{avatarLetter(selectedLabel)}</span>
          <div className="chat-contact">
            <h2>{selectedLabel}</h2>
            {selectedChannel !== 'WhatsApp' ? <small>{selectedChannel}</small> : <div className="chat-phone">
              {selected?.contactName && <small>{/^\d+$/.test(contact) ? '+' + contact : contact}</small>}
              <button type="button" className="chat-copy" aria-label="Copy contact number" title="Copy contact number"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(/^\d+$/.test(contact) ? '+' + contact : contact);
                    setCopyStatus({ contact, message: 'Copied' });
                  } catch {
                    setCopyStatus({ contact, message: 'Copy failed' });
                  }
                }}><span aria-hidden="true" /></button>
              <small role="status">{copyStatus?.contact === contact ? copyStatus.message : ''}</small>
            </div>}
          </div>
        </div>
        <details key={`menu-${contact}`} className="chat-more" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key === 'Escape') {
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary aria-label="More conversation actions" title="More conversation actions">⋮</summary>
          <div className="chat-more-actions">
            <button type="button" aria-expanded={searchOpen} onClick={event => {
              const menu = event.currentTarget.closest('details');
              if (menu) {
                menu.open = false;
                if (searchOpen) menu.querySelector('summary')?.focus();
              }
              setChatSearch(searchOpen ? undefined : { contact, value: '' });
            }}>{searchOpen ? 'Close search' : 'Search chat'}</button>
          </div>
        </details>
        {searchOpen && <input className="chat-search-input" type="search" aria-label="Search messages in this chat"
          autoFocus maxLength={100} placeholder="Search messages or filenames"
          value={chatSearch.value} onChange={event => setChatSearch({ contact, value: event.target.value })} />}
        {selected && user && <ChatWorkflowControls key={`workflow-${contact}`} chat={selected} user={user} disabled={!verified || sending || recording}
          onRefresh={() => setWorkflowRefresh(value => value + 1)}
          onChange={state => {
            threadCache.current.delete(contact);
            setThread(current => current?.chat.contact === contact ? { ...current, chat: { ...current.chat, ...state } } : current);
            setWorkflowRefresh(value => value + 1);
          }} />}
      </header>
      <div className="messages" ref={viewport} onScroll={event => {
        const pane = event.currentTarget;
        followLatest.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 80;
      }}>
        {selected && beforeMessage && <button className="secondary history-load-more" disabled={loadingHistory} onClick={() => void loadOlderMessages()}>
          {loadingHistory ? 'Loading…' : term ? 'Load more matches' : 'Load older messages'}
        </button>}
        {paginationError?.key === historyKey && <p className="error" role="alert">{paginationError.message}</p>}
        {threadError ? <p className="error" role="alert">{threadError}</p> : term ? (result?.error ? <p className="error" role="alert">{result.error}</p> :
          !result ? <Loader label="Searching messages…" /> :
            <p className="search-results" role="status">{result?.page?.nextCursor ? `Showing ${visibleMessages.length} matches` :
              visibleMessages.length ? `${visibleMessages.length} matching ${visibleMessages.length === 1 ? 'message' : 'messages'}` : 'No matching messages.'}</p>)
          : !threadLoaded && !refreshError ? <Loader label="Loading conversation…" /> :
            threadLoaded && !messages.length && <p className="muted">No messages available.</p>}
        {!threadError && (term ? visibleMessages.map(message => [message]) : groupMessages(visibleMessages)).map((group, index, rows) => {
          const message = group.at(-1)!;
          const grouped = group.length > 1;
          const status = grouped ? albumStatusOrder.find(value => group.some(item => item.status === value)) ?? message.status : message.status;
          const timestamp = new Date(message.createdAt);
          const isNewDay = index === 0 || timestamp.toDateString() !== new Date(rows[index - 1][0].createdAt).toDateString();
          return <div className="message-row" key={group[0].id}>
            {isNewDay && <div className="message-date">{timestamp.toDateString() === new Date().toDateString() ? 'Today' : dateFormat.format(timestamp)}</div>}
            <article className={message.incoming ? 'incoming' : 'outgoing'}>
              {message.replyTo && <QuotePreview message={message.replyTo} contactName={selected?.contactName} />}
              {grouped ? <ImageGallery images={group.map(image => ({
                id: image.id, available: Boolean(image.attachment?.available),
                caption: image.incoming && image.body !== '[image]' ? image.body : undefined
              }))} /> : message.attachment ? <MessageMedia id={message.id} attachment={message.attachment}
                caption={message.incoming && message.body !== `[${message.attachment.kind}]` ? message.body : undefined} /> :
                message.audioAvailable || (message.incoming && message.body === '[audio]')
                  ? <VoiceMessage id={message.id} available={message.audioAvailable} />
                  : <div>{message.body}</div>}
              <div className="message-meta">
                <small>{[message.sender?.name, timeFormat.format(timestamp)].filter(Boolean).join(' · ')}</small>
                {!message.incoming && <span className={`delivery-state delivery-state--${status}`} title={deliveryLabels[status] ?? status}>
                  {status === 'sent' || status === 'delivered' || status === 'read' ? <>
                    <span className="sr-only">{deliveryLabels[status]}</span>
                    <span className="delivery-ticks" aria-hidden="true">
                      <span>✓</span>{status !== 'sent' && <span>✓</span>}
                    </span>
                  </> : deliveryLabels[status] ?? status}
                </span>}
                {message.editedAt && <small title={message.messengerEditVersion != null && message.incoming
                  ? 'Edited on Messenger' : 'Message was edited'}>Edited</small>}
                {selectedChannel === 'Messenger' && <MessageReactions key={message.id} contact={contact} id={message.id}
                  page={message.messengerPageReaction} customer={message.messengerCustomerReaction}
                  enabled={canReply && Boolean(message.nativeQuoteAvailable) && ['received', 'sent', 'delivered', 'read'].includes(message.status)}
                  onUpdate={applyReaction} />}
                {verified && canManageMessages && !message.incoming && user?.id && message.senderId === user.id && !message.attachment &&
                  !message.audioAvailable && ['accepted', 'sent', 'delivered', 'read'].includes(message.status) &&
                  <button type="button" className="message-reply" aria-haspopup="dialog"
                    onClick={() => setEditing({ contact, message })}>Edit</button>}
                {replyAllowed && message.status !== 'failed' && message.status !== 'pending' &&
                  (selectedChannel !== 'WhatsApp' || message.whatsappId) && <button type="button" className="message-reply"
                  disabled={!canReply || sending || recording} onClick={() => chooseQuote(message)}>Reply</button>}
              </div>
            </article>
          </div>;
        })}
      </div>
      {editing?.contact === contact && <MessageEdit key={editing.message.id} contact={contact} message={editing.message}
        limit={replyLimit} onClose={() => setEditing(undefined)} onSaved={applyEdit} />}
      <form className="composer" onSubmit={send}>
        {quoted && <div className="composer-quote">
          <div>
            <QuotePreview message={quoted} contactName={selected?.contactName} />
            {(selectedChannel === 'Instagram' || (selectedChannel === 'Messenger' && !quoted.nativeQuoteAvailable)) &&
              <small className="muted">Quote visible in this inbox</small>}
          </div>
          <button type="button" className="secondary" disabled={sending} onClick={() => chooseQuote()}>Remove quote</button>
        </div>}
        <div className="composer-body">
          <div className="composer-fields">
            {picked ? <div className="attachment-preview">
              <div><strong>{picked.recorded ? 'Voice recording' : picked.files.length > 1 ? `${picked.files.length} photos` : picked.files[0].file.name}</strong>
                <small>{(picked.files.reduce((bytes, item) => bytes + item.file.size, 0) / 1_000_000).toFixed(2)} MB</small></div>
              <button type="button" className="secondary" disabled={sending} onClick={() => setAttachment(undefined)}>{picked.files.length > 1 ? 'Remove all' : 'Remove'}</button>
              {picked.files.length > 1 ? <div className="attachment-preview-grid">
                {picked.files.map(item => <AttachmentPreview key={item.id} file={item.file} />)}
              </div> : <AttachmentPreview key={picked.files[0].id} file={picked.files[0].file} />}
            </div> : <label><span className="sr-only">Reply</span><textarea ref={replyInput} placeholder={selected?.contactName ? `Type a message to ${selected.contactName}…` : 'Write a reply…'} rows={2} value={reply} maxLength={replyLimit} disabled={!canReply || sending || recording} onChange={event => setDraft({ contact, text: event.target.value })} /></label>}
            {!picked && <div className="composer-tools">
              {selectedChannel !== 'Instagram' && <><AttachmentPicker disabled={!canReply || sending || recording} maxImages={maxAlbumImages}
                onError={message => setSendError({ contact, message })}
                onFiles={files => {
                  setSendError({ contact, message: '' });
                  setAttachment({ contact, batchId: files.length > 1 ? crypto.randomUUID() : undefined,
                    files: files.map(file => ({ id: crypto.randomUUID(), file })) });
                }} />
              <VoiceRecorder key={contact} disabled={!canReply || sending} onBusy={setRecording}
                onError={message => setSendError({ contact, message })}
                onFile={(file, voice) => setAttachment({ contact, files: [{ file, id: crypto.randomUUID() }], recorded: true, voice })} /></>}
              <select className="composer-quick-replies" aria-label="Quick replies" value="" disabled={quickRepliesDisabled || !quickReplies.length}
                onChange={event => insertQuickReply(quickReplies.find(item => item.shortcut === event.target.value)?.body ?? '')}>
                <option value="">{quickRepliesError ? 'Quick replies unavailable' : 'Quick Replies'}</option>
                {quickReplies.map(item => <option key={item.shortcut} value={item.shortcut}>{item.shortcut} — {item.label}</option>)}
              </select>
              <div className="quick-reply-shortcuts" aria-label="Quick reply shortcuts">
                {quickReplies.slice(0, 3).map(item => <button key={item.shortcut} type="button" disabled={quickRepliesDisabled} onClick={() => insertQuickReply(item.body)}>
                  <span>{item.shortcut}</span>{item.label}
                </button>)}
              </div>
            </div>}
          </div>
          <button className="composer-send" aria-label={picked?.recorded ? 'Send voice' : picked ? picked.files.length > 1 ? 'Send photos' : 'Send file' : 'Send reply'} disabled={!canReply || sending || recording || (!picked && !reply.trim())}>
            {sending ? <Loader label="Sending…" variant="inline" /> : <span aria-hidden="true">➤</span>}
          </button>
        </div>
        {verified && selected && !canReply && <small>{selected.resolvedAt ? 'Reopen this conversation to reply.' :
          !replyWindowOpen ? 'A new customer message opens the 24-hour reply window.' :
            selected.assignedToId ? 'Only the assigned team member or an administrator can reply.' : 'Assign this conversation to yourself to reply.'}</small>}
        {sendError.contact === contact && sendError.message && <small className="error" role="alert">{sendError.message}</small>}
      </form>
    </section> : <section className="empty"><div><h2>No conversation selected</h2><p>Select a conversation to read messages and reply.</p></div></section>}
  </div>;
}

export default function InboxPage() {
  return <Suspense fallback={<Loader label="Loading inbox…" />}><Inbox /></Suspense>;
}
