import type { MainCtx } from '$slick';

const IDLE_MS = 5 * 60_000;
const HELLO_MS = 8_000;

export type LiveTarget = {
  accountId: string;
  teamId: string;
  token: string;
  cookie: string;
  socketUrl: string;
  gateway?: string;
  enterpriseId?: string;
};

type Connection = {
  key: string;
  accountId: string;
  teamId: string;
  socket: WebSocket;
  ready: Promise<boolean>;
  idle?: ReturnType<typeof setTimeout>;
  nextId: number;
};

export function liveSocketUrl(target: LiveTarget): string {
  const url = new URL(target.socketUrl);
  if (url.protocol !== 'wss:' || !/^wss-[a-z0-9-]+\.slack\.com$/.test(url.hostname) || url.username || url.password)
    throw new Error('bad socket url');
  url.pathname = '/';
  url.search = '';
  url.searchParams.set('token', target.token);
  url.searchParams.set('sync_desync', '1');
  url.searchParams.set('slack_client', 'desktop');
  url.searchParams.set(
    'start_args',
    `?${new URLSearchParams({ agent: 'client', org_wide_aware: 'true', connect_only: 'true', no_presence: 'true', ms_latest: 'true' })}`,
  );
  if (target.gateway && /^[A-Za-z0-9-]{1,64}$/.test(target.gateway))
    url.searchParams.set('gateway_server', target.gateway);
  if (target.enterpriseId) url.searchParams.set('enterprise_id', target.enterpriseId);
  return url.href;
}

export function createLiveConnections(ctx: MainCtx) {
  const connections = new Map<string, Connection>();
  const key = (accountId: string, teamId: string) => `${accountId}:${teamId}`;

  const status = (accountId: string, teamId: string, state: 'open' | 'closed') =>
    ctx.emit('live-status', { accountId, teamId, state });

  function touch(connection: Connection) {
    clearTimeout(connection.idle);
    connection.idle = setTimeout(() => close(connection.key), IDLE_MS);
  }

  function close(id: string) {
    const connection = connections.get(id);
    if (!connection) return;
    connections.delete(id);
    clearTimeout(connection.idle);
    try {
      connection.socket.close();
    } catch {}
    status(connection.accountId, connection.teamId, 'closed');
  }

  function reuse(accountId: string, teamId: string): Promise<boolean> | undefined {
    const existing = connections.get(key(accountId, teamId));
    if (existing) touch(existing);
    return existing?.ready;
  }

  function open(target: LiveTarget): Promise<boolean> {
    const id = key(target.accountId, target.teamId);
    const existing = reuse(target.accountId, target.teamId);
    if (existing) return existing;
    // Electron's Node WebSocket takes undici's non-standard `headers` init.
    const socket = new WebSocket(liveSocketUrl(target), {
      headers: { Cookie: target.cookie, Origin: 'https://app.slack.com' },
    } as unknown as string[]);
    let settle: (ok: boolean) => void = () => {};
    const ready = new Promise<boolean>((resolve) => (settle = resolve));
    const connection: Connection = {
      key: id,
      accountId: target.accountId,
      teamId: target.teamId,
      socket,
      ready,
      nextId: 1,
    };
    connections.set(id, connection);
    const timer = setTimeout(() => {
      settle(false);
      // Drop it so the next open reconnects instead of reusing a failed handshake.
      if (connections.get(id) === connection) close(id);
    }, HELLO_MS);
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data.type === 'hello') {
        clearTimeout(timer);
        settle(true);
        status(target.accountId, target.teamId, 'open');
        return;
      }
      if (data.type === 'message' && data.is_ephemeral === true)
        ctx.emit('live-event', { accountId: target.accountId, teamId: target.teamId, event: data });
    });
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      settle(false);
      if (connections.get(id) === connection) close(id);
    });
    socket.addEventListener('error', () => ctx.log?.('live.error', {}));
    touch(connection);
    return ready;
  }

  async function typing(accountId: string, teamId: string, channel: string, threadTs?: string): Promise<boolean> {
    const connection = connections.get(key(accountId, teamId));
    if (!connection || !(await connection.ready)) return false;
    touch(connection);
    connection.socket.send(
      JSON.stringify({
        id: connection.nextId++,
        type: 'user_typing',
        channel,
        ...(threadTs ? { thread_ts: threadTs } : {}),
      }),
    );
    return true;
  }

  function closeAccount(accountId?: string) {
    for (const id of Array.from(connections.keys())) if (!accountId || id.startsWith(`${accountId}:`)) close(id);
  }

  return { open, reuse, typing, close: closeAccount };
}
