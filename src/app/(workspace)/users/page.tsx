'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, errorMessage, initials, type Chat } from '../../client';
import { contactChannel, contactLabel } from '../../../components/channel-select';
import Loader from '../../../components/loader';

export default function UsersPage() {
  const [contacts, setContacts] = useState<Chat[]>();
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<Chat[]>('chats', 'GET', undefined, controller.signal).then(setContacts).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    });
    return () => controller.abort();
  }, [attempt]);

  const matches = contacts?.filter(contact => `${contact.contactName ?? ''} ${contact.contact}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="page">
    <header className="page-heading"><h1>Users</h1><p>Contacts from your retained conversations.</p></header>
    <div className="panel">
      <div className="panel-heading"><h2>Contacts</h2><input type="search" aria-label="Search contacts" placeholder="Search by name or number" value={search} onChange={event => setSearch(event.target.value)} /></div>
      {error ? <div className="panel-body"><p className="error" role="alert">{error}</p><button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry</button></div> :
        matches?.length ? <div className="table-wrap"><table><thead><tr><th>Contact</th><th>Number</th><th>Last activity</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{matches.map(contact => <tr key={contact.contact}>
            <td><div className="account-row"><span className="avatar" aria-hidden="true">{initials(contactLabel(contact.contact, contact.contactName))}</span><strong>{contactLabel(contact.contact, contact.contactName)}</strong></div></td>
            <td>{contactChannel(contact.contact) === 'WhatsApp' ? contact.contact : contactChannel(contact.contact)}</td><td>{new Date(contact.createdAt).toLocaleString()}</td>
            <td><Link className="action-link" href={'/inbox?contact=' + encodeURIComponent(contact.contact)}>Open chat</Link></td>
          </tr>)}</tbody></table></div> : !contacts ? <Loader label="Loading contacts…" /> :
            <p className="panel-body muted" role="status">{search ? 'No matching contacts.' : 'No contacts yet.'}</p>}
    </div>
  </section>;
}
