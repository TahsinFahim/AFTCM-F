'use client';

import { createContext } from 'react';

export type User = { id: string; name: string; email: string; admin: boolean; active: boolean };
export type ChatWorkflow = { assignedToId: string | null; assignedToName: string | null; resolvedAt: string | null };
export type Chat = Partial<ChatWorkflow> & { contact: string; contactName?: string; body: string; createdAt: string; latestIncomingId?: string | null; latestIncomingAt?: string | null; unreadCount?: number };
export const WorkspaceUser = createContext<User | null>(null);

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
  const form = body instanceof FormData ? body : undefined;
  const response = await fetch('/inbox-api/' + path, {
    method, signal, cache: 'no-store',
    ...(method === 'GET' ? {} : form ? { headers: { 'X-Inbox-Upload': '1' }, body: form } :
      { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') window.dispatchEvent(new Event('inbox-session-expired'));
    throw new ApiError(response.status, typeof data?.message === 'string' ? data.message : 'Could not reach the inbox server.');
  }
  return data as T;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}
export type QuickReply = { shortcut: string; label: string; body: string };
