export const runtime = 'nodejs';

const responseHeaders = { 'Cache-Control': 'private, no-store' };
const methods: Record<string, readonly string[]> = {
  login: ['POST'],
  logout: ['POST'],
  me: ['GET'],
  team: ['GET', 'POST'],
  reports: ['GET'],
  'billing-usage': ['GET'],
  'quick-replies': ['GET', 'POST'],
  chats: ['GET']
};

async function proxy(request: Request, context: RouteContext<'/inbox-api/[...path]'>) {
  const { path } = await context.params;
  const [resource, id, action] = path;
  const validId = id && id !== '.' && id !== '..' && !/[\\/%]/.test(id);
  const isMedia = path.length === 3 && resource === 'messages' && validId && (action === 'audio' || action === 'attachment');
  const isAttachment = path.length === 3 && resource === 'chats' && validId && action === 'attachment';
  const isSeen = path.length === 3 && resource === 'chats' && validId && action === 'seen';
  const isChatPatch = path.length === 3 && resource === 'chats' && validId && ['workflow', 'edit', 'reaction'].includes(action);
  const isOpen = path.length === 3 && resource === 'chats' && validId && action === 'open';
  const allowedMethods = isMedia ? ['GET'] : isChatPatch ? ['PATCH'] : isAttachment || isSeen || isOpen ? ['POST'] : path.length === 1 && Object.hasOwn(methods, resource)
    ? methods[resource]
    : path.length === 2 && validId
      ? resource === 'chats' ? ['GET', 'POST'] : resource === 'team' ? ['PATCH'] : undefined
      : undefined;
  if (!allowedMethods) return Response.json({ message: 'Not found' }, { status: 404, headers: responseHeaders });
  if (!allowedMethods.includes(request.method)) {
    return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: allowedMethods.join(', ') } });
  }
  if (isAttachment && request.headers.get('x-inbox-upload') !== '1') {
    return Response.json({ message: 'Invalid upload request.' }, { status: 403, headers: responseHeaders });
  }

  const base = process.env.BACKEND_SERVICE_URL || process.env.INBOX_API_URL ||
    (process.env.VERCEL === '1' ? undefined : 'http://127.0.0.1:3001');
  if (!base) {
    return Response.json({ message: 'Inbox backend is unavailable' }, { status: 503, headers: responseHeaders });
  }

  const headers = new Headers();
  for (const name of isMedia ? ['cookie', 'range'] : ['content-type', 'cookie', 'x-inbox-upload']) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  try {
    const started = performance.now();
    const url = new URL(`/api/${path.map(encodeURIComponent).join('/')}`, base);
    url.search = new URL(request.url).search;
    const upstream = await fetch(url, {
      method: request.method,
      headers,
      body: request.method === 'GET' ? undefined : await request.arrayBuffer(),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(isAttachment ? 35_000 : 25_000)])
    });

    const outgoing = new Headers(responseHeaders);
    const upstreamTiming = upstream.headers.get('server-timing');
    const proxyTiming = `proxy_upstream;dur=${(performance.now() - started).toFixed(1)}`;
    outgoing.set('Server-Timing', upstreamTiming ? `${proxyTiming}, ${upstreamTiming}` : proxyTiming);
    const contentType = upstream.headers.get('content-type');
    if (contentType) outgoing.set('content-type', contentType);
    if (isMedia) {
      for (const name of ['content-range', 'accept-ranges', 'content-disposition', 'x-content-type-options']) {
        const value = upstream.headers.get(name);
        if (value) outgoing.set(name, value);
      }
      const length = upstream.headers.get('content-length');
      if (length && !upstream.headers.has('content-encoding')) outgoing.set('content-length', length);
    }
    for (const cookie of upstream.headers.getSetCookie()) outgoing.append('set-cookie', cookie);
    return new Response(upstream.body, { status: upstream.status, headers: outgoing });
  } catch {
    return Response.json({ message: 'Inbox backend is unavailable' }, { status: 502, headers: responseHeaders });
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH };
