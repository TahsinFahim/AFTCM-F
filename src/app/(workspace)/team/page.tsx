'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { api, errorMessage, initials, type User } from '../../client';
import Loader from '../../../components/loader';

export default function TeamPage() {
  const [members, setMembers] = useState<User[]>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<{ memberId?: string }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<User[]>('team', 'GET', undefined, controller.signal).then(setMembers).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    });
    return () => controller.abort();
  }, [attempt]);

  async function update(action: () => Promise<void>, memberId?: string) {
    setPending({ memberId });
    setError('');
    try { await action(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(undefined); }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    void update(async () => {
      const member = await api<User>('team', 'POST', data);
      setMembers(list => [...(list ?? []), member].sort((a, b) => a.name.localeCompare(b.name)));
      form.reset();
    });
  }

  return <section className="page">
    <header className="page-heading"><h1>Team</h1><p>Manage staff access to the shared inbox.</p></header>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="panel">
      <div className="panel-heading"><h2>Add team member</h2></div>
      <form className="member-form panel-body" onSubmit={add}>
        <label>Name<input name="name" maxLength={100} required /></label>
        <label>Email<input name="email" type="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
        <button disabled={Boolean(pending) || !members}>{pending && !pending.memberId ? <Loader label="Adding member…" variant="inline" /> : 'Add member'}</button>
      </form>
    </div>
    <div className="panel">
      <div className="panel-heading"><h2>Team members</h2></div>
      {members ? <div className="table-wrap"><table><thead><tr><th>Member</th><th>Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{members.map(member => <tr key={member.id}>
          <td><div className="account-row"><span className="avatar" aria-hidden="true">{initials(member.name)}</span><div><strong>{member.name}</strong><small>{member.email}</small></div></div></td>
          <td>{member.admin ? 'Administrator' : 'Agent'}</td><td><span className={member.active ? 'status active' : 'status'}>{member.active ? 'Active' : 'Inactive'}</span></td>
          <td>{!member.admin && <button className="secondary" disabled={Boolean(pending)} onClick={() => void update(async () => {
            await api('team/' + member.id, 'PATCH', { active: !member.active });
            setMembers(list => list?.map(user => user.id === member.id ? { ...user, active: !member.active } : user));
          }, member.id)}>{pending?.memberId === member.id ? <Loader label="Updating…" variant="inline" /> : member.active ? 'Deactivate' : 'Activate'}</button>}</td>
        </tr>)}</tbody></table></div> : error ? <div className="panel-body"><button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry</button></div> : <Loader label="Loading team…" />}
    </div>
  </section>;
}
