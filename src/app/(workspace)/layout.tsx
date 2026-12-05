'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, ApiError, errorMessage, initials, WorkspaceUser, type User } from '../client';
import Loader from '../../components/loader';

const pages = [
  { href: '/inbox', label: 'Inbox', mark: 'inbox', admin: false },
  { href: '/users', label: 'Users', mark: 'users', admin: false },
  { href: '/team', label: 'Team', mark: 'team', admin: true },
  { href: '/reports', label: 'Reports', mark: 'reports', admin: true },
  { href: '/billing-usage', label: 'Billing & Usage', mark: 'billing', admin: true },
  { href: '/quick-replies', label: 'Quick Replies', mark: 'quick-replies', admin: true }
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

  if (user === undefined && !error) return <Loader label="Checking session…" variant="screen" />;

  if (!user) return <main className="signin">
    <section className="login-card">
      <span className="brand-mark" aria-hidden="true">O</span>
      <h1>Onehaatbd Inbox</h1>
      {user === null ? <form onSubmit={signIn}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required /></label>
        <button disabled={busy}>{busy ? <Loader label="Signing in…" variant="inline" /> : 'Sign in'}</button>
      </form> : <button onClick={() => void loadSession()}>Retry</button>}
      {error && <p role="alert" className="error">{error}</p>}
      <a href="/privacy-policy">Privacy policy</a>
    </section>
  </main>;

  return <div className="dashboard">
    <aside className="navigation">
      <Link className="brand" href="/inbox" aria-label="Onehaatbd Inbox"><span className="brand-mark" aria-hidden="true">O</span></Link>
      <nav aria-label="Workspace">
        {pages.filter(page => user.admin || !page.admin).map(page =>
          <Link key={page.href} href={page.href} title={page.label} aria-label={page.label} aria-current={path === page.href ? 'page' : undefined}>
            <span className={'nav-mark mark-' + page.mark} aria-hidden="true" />
          </Link>)}
      </nav>
      <div className="account">
        <span className="avatar" title={user.name} aria-label={user.name}>{initials(user.name)}</span>
        <button className="secondary" type="button" title={busy ? 'Signing out…' : 'Sign out'} aria-label={busy ? 'Signing out' : 'Sign out'} aria-busy={busy} disabled={busy} onClick={() => void signOut()}>
          <span className="nav-mark mark-sign-out" aria-hidden="true" />
        </button>
      </div>
    </aside>
    <main className="dashboard-main">
      {error && <p role="alert" className="error banner">{error}</p>}
      {pages.some(page => page.href === path && page.admin) && !user.admin
        ? <div className="page"><h1>Access restricted</h1><Link href="/inbox">Back to Inbox</Link></div>
        : <WorkspaceUser.Provider value={user}>{children}</WorkspaceUser.Provider>}
    </main>
  </div>;
}
