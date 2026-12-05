'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage, type Chat, type ChatWorkflow, type User } from '../../client';
import Loader from '../../loader';

type Action = 'claim' | 'assign' | 'resolve' | 'reopen';

export default function ChatWorkflowControls({ chat, user, disabled, showAssignee, onChange, onRefresh }: {
  chat: Chat;
  user: User;
  disabled: boolean;
  showAssignee: boolean;
  onChange: (workflow: ChatWorkflow) => void;
  onRefresh: () => void;
}) {
  const [assigning, setAssigning] = useState(false);
  const [members, setMembers] = useState<User[]>();
  const [pending, setPending] = useState<Action>();
  const [error, setError] = useState('');
  const canManage = user.admin || chat.assignedToId === user.id;

  useEffect(() => {
    if (!assigning) return;
    const controller = new AbortController();
    api<User[]>('team', 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setMembers(data.filter(member => member.active)); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [assigning]);

  async function change(action: Action, assigneeId?: string | null) {
    if (pending || disabled) return;
    setPending(action);
    setError('');
    try {
      const state = await api<ChatWorkflow>(`chats/${encodeURIComponent(chat.contact)}/workflow`, 'PATCH', { action, assigneeId });
      onChange(state);
      if (action === 'assign') setAssigning(false);
    } catch (failure) {
      setError(errorMessage(failure));
      onRefresh();
    } finally {
      setPending(undefined);
    }
  }

  function actionButton(action: Action, label: string) {
    return <button type="button" className="secondary" disabled={disabled || Boolean(pending)} onClick={() => void change(action)}>
      {pending === action ? <Loader label="Updating…" variant="inline" /> : label}
    </button>;
  }

  return <div className="workflow-controls">
    <div className="workflow-actions" aria-label="Conversation ownership">
      <span className={chat.resolvedAt ? 'status' : 'status active'}>{chat.resolvedAt ? 'Resolved' : 'Open'}</span>
      {showAssignee && chat.assignedToName && <span className="workflow-owner">Assigned to {chat.assignedToName}</span>}
      {!chat.resolvedAt && !chat.assignedToId && actionButton('claim', 'Assign to me')}
      {!chat.resolvedAt && canManage && actionButton('resolve', 'Resolve')}
      {chat.resolvedAt && (canManage || !chat.assignedToId) && actionButton('reopen', 'Reopen')}
      {user.admin && <button type="button" className="secondary" aria-expanded={assigning}
        disabled={disabled || Boolean(pending)} onClick={() => {
          setError('');
          setMembers(undefined);
          setAssigning(value => !value);
        }}>
        {assigning ? 'Close assignment' : chat.assignedToId ? 'Reassign' : 'Assign'}
      </button>}
    </div>
    {assigning && (members ? <form className="workflow-actions" key={chat.assignedToId ?? ''} onSubmit={event => {
      event.preventDefault();
      const id = new FormData(event.currentTarget).get('assignee');
      void change('assign', typeof id === 'string' && id ? id : null);
    }}>
      <label>Team member<select name="assignee" defaultValue={chat.assignedToId ?? ''} disabled={disabled || Boolean(pending)}>
        <option value="">Unassigned</option>
        {members.map(member => <option key={member.id} value={member.id}>{member.name} ({member.email})</option>)}
      </select></label>
      <button disabled={disabled || Boolean(pending)}>{pending === 'assign' ? <Loader label="Saving…" variant="inline" /> : 'Save assignment'}</button>
    </form> : !error && <Loader label="Loading team…" variant="inline" />)}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
