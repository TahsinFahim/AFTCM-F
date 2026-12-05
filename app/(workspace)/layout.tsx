'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, ApiError, errorMessage, initials, type User } from '../client';

const pages = [
  { href: '/inbox', label: 'Inbox', admin: false },
  { href: '/users', label: 'Users', admin: false },
  { href: '/team', label: 'Team', admin: true },
  { href: '/reports', label: 'Reports', admin: true }
];

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const loadSession = useCallback(async (signal?: AbortSignal) => {
    setError('');
    try { setUser(await api<User>('me', 'GET', undefined, signal)); }
    catch (failure) {
      if (signal?.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) setUser(null);
      else setError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const expire = () => setUser(null);
    window.addEventListener('inbox-session-expired', expire);
    void loadSession(controller.signal);
    return () => {
      controller.abort();
      window.removeEventListener('inbox-session-expired', expire);
    };
  }, [loadSession]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      await api('login', 'POST', data);
      await loadSession();
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 401 ? 'Email or password is incorrect.' : errorMessage(failure));
    } finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await api('logout', 'POST');
      setUser(null);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  if (!user) return <main className="signin">
    <section className="login-card">
      <span className="brand-mark" aria-hidden="true">O</span>
      <h1>Onehaatbd Inbox</h1>
      {user === null ? <form onSubmit={signIn}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required /></label>
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form> : error ? <button onClick={() => void loadSession()}>Retry</button> : <p role="status">Checking session…</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <a href="/privacy-policy">Privacy policy</a>
    </section>
  </main>;

  return <div className="dashboard">
    <aside className="navigation">
      <Link className="brand" href="/inbox"><span className="brand-mark" aria-hidden="true">O</span><span>Onehaatbd<small>WhatsApp Inbox</small></span></Link>
      <nav aria-label="Workspace">
        {pages.filter(page => user.admin || !page.admin).map(page =>
          <Link key={page.href} href={page.href} aria-current={path === page.href ? 'page' : undefined}>{page.label}</Link>)}
      </nav>
      <div className="account">
        <div className="account-row"><span className="avatar" aria-hidden="true">{initials(user.name)}</span>
          <div><strong>{user.name}</strong><small>{user.admin ? 'Administrator' : 'Agent'}</small></div>
        </div>
        <button className="secondary" disabled={busy} onClick={() => void signOut()}>Sign out</button>
      </div>
    </aside>
    <main className="dashboard-main">
      {error && <p role="alert" className="error banner">{error}</p>}
      {pages.some(page => page.href === path && page.admin) && !user.admin
        ? <div className="page"><h1>Access restricted</h1><Link href="/inbox">Back to Inbox</Link></div>
        : children}
    </main>
  </div>;
}
