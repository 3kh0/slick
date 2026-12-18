import type { MainCtx, SlickMainPlugin } from '$slick';
import type { LocalConfigTeam } from '../../app/slack/localConfig.ts';
import { workspaceConfigFor } from '../../app/api/accounts.ts';
import type { AccountSummary, SessionCookie, StoredAccount } from './types.ts';
import { workspaceIconUrl } from './session.ts';
import { serialQueue } from '../../shared/queue.ts';
import { record } from '../../shared/objects.ts';
import { createLiveConnections } from './live.ts';
import { SEND_AS_METHODS } from './sendAs.ts';
import { cookieValue, isTokenPair, MAX_TOKEN_PAIRS, type TokenPair } from './tokens.ts';

const SLACK_URL = 'https://app.slack.com';
const COOKIE_DOMAIN = '.slack.com';
const SECRET_KEY = 'accounts';
const SESSION_COOKIES = ['d', 'd-s', 'uc'];
const ID = /^[A-Z][A-Z0-9]{5,}$/;

function object(value: unknown): Record<string, unknown> | null {
  return record(value) ? value : null;
}

function validTeam(value: unknown): LocalConfigTeam | null {
  const team = object(value);
  if (!team) return null;
  if (typeof team.user_id !== 'string' || !ID.test(team.user_id)) return null;
  if (typeof team.token !== 'string' || !team.token) return null;
  return team as LocalConfigTeam;
}

async function load(ctx: MainCtx): Promise<Record<string, StoredAccount>> {
  const text = await ctx.secrets.read(SECRET_KEY);
  if (text === null) return {};
  const accounts = object(JSON.parse(text));
  if (!accounts) throw new Error('saved accounts are unreadable');
  return accounts as Record<string, StoredAccount>;
}

async function save(ctx: MainCtx, accounts: Record<string, StoredAccount>): Promise<void> {
  if (!(await ctx.secrets.write(SECRET_KEY, JSON.stringify(accounts)))) throw new Error('could not save accounts');
}

let live: ReturnType<typeof createLiveConnections> | undefined;

const enqueue = serialQueue();
const sessionQueue = serialQueue();
function update<T>(ctx: MainCtx, change: (accounts: Record<string, StoredAccount>) => T): Promise<T> {
  return enqueue(async () => {
    const accounts = await load(ctx);
    const result = change(accounts);
    await save(ctx, accounts);
    return result;
  });
}

function summary(account: StoredAccount): AccountSummary {
  return {
    userId: account.userId,
    teamId: account.teamId,
    enterpriseId: account.enterpriseId,
    label: `${account.team.name || account.team.domain || account.teamId} · ${account.userId}`,
    updatedAt: account.updatedAt,
    workspaces: Object.fromEntries(
      Object.entries(account.workspaceConfig?.teams ?? { [account.teamId]: account.team }).map(([id, team]) => [
        id,
        {
          userId: team.user_id!,
          enterpriseId: typeof team.enterprise_id === 'string' ? team.enterprise_id : undefined,
          name: typeof team.name === 'string' ? team.name : undefined,
          domain: typeof team.domain === 'string' ? team.domain : undefined,
          iconUrl: workspaceIconUrl(team.icon),
        },
      ]),
    ),
  };
}

async function readSessionCookies(ctx: MainCtx): Promise<SessionCookie[]> {
  const cookies: SessionCookie[] = [];
  for (const name of SESSION_COOKIES) {
    const cookie = await ctx.cookies.get({ url: SLACK_URL, name });
    if (!cookie?.value || (name !== 'd' && cookie.name !== name)) continue;
    cookies.push({
      name,
      value: cookie.value,
      domain: cookie.domain ?? COOKIE_DOMAIN,
      path: cookie.path ?? '/',
      secure: cookie.secure ?? true,
      httpOnly: cookie.httpOnly ?? true,
      sameSite: cookie.sameSite ?? 'lax',
      expirationDate: cookie.expirationDate,
    });
  }
  return cookies;
}

function accountCookies(account: StoredAccount): SessionCookie[] {
  const cookies = (account.sessionCookies ?? []).filter(
    (cookie) =>
      SESSION_COOKIES.includes(cookie.name) &&
      typeof cookie.value === 'string' &&
      /(^|\.)slack\.com$/.test(cookie.domain ?? COOKIE_DOMAIN),
  );
  return [
    {
      name: 'd',
      domain: COOKIE_DOMAIN,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      expirationDate: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 60 * 60,
      ...cookies.find((cookie) => cookie.name === 'd'),
      value: account.xoxd,
    },
    ...cookies.filter((cookie) => cookie.name !== 'd'),
  ];
}

async function capture(
  ctx: MainCtx,
  teamId: unknown,
  value: unknown,
  config?: unknown,
  readConfig?: () => Promise<unknown>,
): Promise<AccountSummary> {
  if (typeof teamId !== 'string' || !ID.test(teamId)) throw new Error('bad team id');
  const team = validTeam(value);
  if (!team) throw new Error('bad account data');

  const sessionCookies = await readSessionCookies(ctx);
  const cookie = sessionCookies.find((entry) => entry.name === 'd');
  if (!cookie?.value) throw new Error('session cookie unavailable');

  const account: StoredAccount = {
    userId: team.user_id!,
    teamId,
    enterpriseId: typeof team.enterprise_id === 'string' ? team.enterprise_id : undefined,
    team: { ...team },
    xoxd: cookie.value,
    sessionCookies,
    updatedAt: Date.now(),
    ...(config === undefined ? {} : { workspaceConfig: workspaceConfigFor(config, teamId, team) }),
  };
  const capturedConfig = account.workspaceConfig;
  const previous = Object.values(await load(ctx)).filter((saved) => saved.xoxd === cookie.value);
  // Older versions saved one record per workspace. Carry omitted memberships
  // forward only from this exact cookie session, then reverify the entire union.
  // Never delete an old singleton just because the live workspace list is smaller.
  const priorTeams = Object.assign(
    {},
    ...previous.map((saved) => saved.workspaceConfig?.teams ?? { [saved.teamId]: saved.team }),
  ) as Record<string, LocalConfigTeam>;
  if (
    previous.some((saved) => saved.workspaceConfig) ||
    Object.keys(priorTeams).some((id) => id !== teamId) ||
    capturedConfig
  ) {
    account.workspaceConfig = workspaceConfigFor(
      {
        teams: { ...priorTeams, ...(capturedConfig?.teams ?? { [teamId]: team }) },
        orderedTeamIds: [
          ...(capturedConfig?.orderedTeamIds ?? [teamId]),
          ...previous.flatMap((saved) => saved.workspaceConfig?.orderedTeamIds ?? [saved.teamId]),
        ],
      },
      teamId,
      team,
    );
  }
  ctx.log?.('capture.start', { cookieCount: sessionCookies.length });
  account.sessionCookies = await verifyWorkspaceSession(ctx, account);
  // A redirect may replace the cookie while auth.test is in flight.
  if (JSON.stringify(await readSessionCookies(ctx)) !== JSON.stringify(sessionCookies))
    throw new Error('The Slack session changed while saving the account. Try again.');
  if (
    readConfig &&
    capturedConfig &&
    JSON.stringify(workspaceConfigFor(await readConfig(), teamId, team)) !== JSON.stringify(capturedConfig)
  )
    throw new Error('The Slack workspace list changed while saving the account. Try again.');
  await update(ctx, (accounts) => {
    // User IDs are workspace-local. One cookie session is one saved login even
    // when visiting its other workspaces yields different member IDs.
    const matching =
      Object.values(accounts).find((saved) => saved.xoxd === account.xoxd) ??
      Object.values(accounts).find((saved) => {
        const oldTeams = saved.workspaceConfig?.teams ?? { [saved.teamId]: saved.team };
        const newTeams = account.workspaceConfig?.teams ?? { [account.teamId]: account.team };
        const ids = Object.keys(newTeams);
        return (
          ids.length === Object.keys(oldTeams).length &&
          ids.every((id) => oldTeams[id]?.user_id === newTeams[id]?.user_id)
        );
      });
    // Cookie rotation may happen on any workspace. Keep the saved ID only when
    // the entire freshly verified membership set matches; never borrow old tokens.
    if (matching) account.userId = matching.userId;
    accounts[account.userId] = account;
    for (const [id, saved] of Object.entries(accounts))
      if (id !== account.userId && saved.xoxd === account.xoxd) delete accounts[id];
  });
  ctx.log?.('capture.saved', { success: true });
  return summary(account);
}

class InvalidSession extends Error {}

async function checkyCheck(
  ctx: MainCtx,
  account: StoredAccount,
  initialCookies = accountCookies(account),
  allowFallback = true,
  teamIds?: string[],
): Promise<SessionCookie[]> {
  const host = slackHost(account.team);

  const probe = async (cookies: SessionCookie[]) => {
    try {
      const response = await ctx.net.fetch(new URL('/api/auth.test', host).href, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: cookieHeader(cookies),
        },
        body: new URLSearchParams({ token: account.team.token! }).toString(),
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (response.status !== 200) throw new Error('auth unavailable');
      const result: { ok?: boolean; error?: string; user_id?: string; team_id?: string; enterprise_id?: string } =
        JSON.parse(response.body);
      if (!result || typeof result.ok !== 'boolean') throw new Error('bad auth response');
      ctx.log?.('auth.result', { success: result.ok, cookieCount: cookies.length });
      return result;
    } catch {
      ctx.log?.('auth.unavailable', { reason: 'failed' });
      throw new Error('Could not verify the saved account. Check your connection and try again.');
    }
  };
  let cookies = initialCookies;
  let result = await probe(cookies);
  if (allowFallback && !result.ok && result.error === 'invalid_auth' && cookies.some((cookie) => cookie.name !== 'd')) {
    // Companions may be stale or scoped to a different host. Retry ONLY this
    // account's saved token + saved d, never the active account's cookie jar.
    cookies = cookies.filter((cookie) => cookie.name === 'd');
    result = await probe(cookies);
  }
  if (!result.ok) {
    const code =
      typeof result.error === 'string' && /^[a-z_]{1,64}$/.test(result.error) ? result.error : 'unknown_error';
    if (['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive'].includes(code))
      throw new InvalidSession(`Slack rejected this session (${code}). Sign in to this account again.`);
    throw new Error(`Slack could not verify this session (${code}). Try again.`);
  }
  if (result.user_id !== account.team.user_id)
    throw new Error('The Slack session does not match this account. Wait for sign-in to finish and try again.');
  if (teamIds && !teamIds.includes(result.team_id ?? '') && !teamIds.includes(result.enterprise_id ?? ''))
    throw new Error('The Slack session does not match this workspace. Wait for sign-in to finish and try again.');
  return cookies;
}

async function verifyWorkspaceSession(ctx: MainCtx, account: StoredAccount): Promise<SessionCookie[]> {
  if (!account.workspaceConfig) return checkyCheck(ctx, account);
  const config = workspaceConfigFor(account.workspaceConfig, account.teamId, account.team);
  const cookies = accountCookies(account);
  const verify = async (bundle: SessionCookie[]) => {
    for (const [id, team] of Object.entries(config.teams)) {
      // Slack also indexes Enterprise Grid under an E ID. Its auth.test may
      // return the concrete T ID; accept only an alias from this same snapshot.
      const ids = [
        id,
        ...Object.entries(config.teams)
          .filter(
            ([, alias]) => alias.enterprise_id === id && alias.user_id === team.user_id && alias.token === team.token,
          )
          .map(([aliasId]) => aliasId),
      ];
      await checkyCheck(ctx, { ...account, team, teamId: id }, bundle, false, ids);
    }
    return bundle;
  };
  try {
    return await verify(cookies);
  } catch (error) {
    if (
      !(error instanceof InvalidSession) ||
      !error.message.includes('(invalid_auth)') ||
      !cookies.some((cookie) => cookie.name !== 'd')
    )
      throw error;
    // Reverify the WHOLE set with one bundle; never mix successes from different jars.
    return verify(cookies.filter((cookie) => cookie.name === 'd'));
  }
}

type AuthTest = {
  ok?: boolean;
  error?: string;
  url?: string;
  team?: string;
  team_id?: string;
  user_id?: string;
  enterprise_id?: string;
};

async function tokenCall<T>(ctx: MainCtx, url: string, token: string, cookie: string): Promise<T> {
  let response: Awaited<ReturnType<MainCtx['net']['fetch']>>;
  try {
    response = await ctx.net.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `d=${cookie}` },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
  } catch {
    throw new Error('Could not reach Slack. Check your connection and try again.');
  }
  if (response.status === 429) throw new Error('Slack is rate limiting requests. Try again in a minute.');
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new Error(`Slack returned an unexpected response (HTTP ${response.status}).`);
  }
}

async function importToken(ctx: MainCtx, pair: TokenPair): Promise<AccountSummary> {
  const xoxd = cookieValue(pair.xoxd);
  const who = await tokenCall<AuthTest>(ctx, `${SLACK_URL}/api/auth.test`, pair.xoxc, xoxd);
  if (!who?.ok) {
    const code = typeof who?.error === 'string' && /^[a-z_]{1,64}$/.test(who.error) ? who.error : 'unknown_error';
    throw new Error(
      code === 'invalid_auth' || code === 'not_authed'
        ? 'Slack rejected these tokens. Check that the xoxc token and xoxd cookie are from the same sign-in.'
        : `Slack rejected these tokens (${code}).`,
    );
  }
  const teamId = who.team_id;
  const userId = who.user_id;
  if (!teamId || !ID.test(teamId) || !userId || !ID.test(userId)) throw new Error('Slack returned an unknown account.');
  const team: LocalConfigTeam = {
    id: teamId,
    name: typeof who.team === 'string' ? who.team : undefined,
    url: who.url,
    user_id: userId,
    token: pair.xoxc,
    ...(who.enterprise_id && ID.test(who.enterprise_id) && who.enterprise_id !== teamId
      ? { enterprise_id: who.enterprise_id }
      : {}),
  };
  let host: URL;
  try {
    host = slackHost(team);
  } catch {
    throw new Error('Slack returned an unexpected workspace address for these tokens.');
  }
  const info = await tokenCall<{ ok?: boolean; team?: Record<string, unknown> }>(
    ctx,
    new URL('/api/team.info', host).href,
    pair.xoxc,
    xoxd,
  ).catch(() => null);
  if (info?.ok && info.team?.id === teamId) {
    for (const key of ['name', 'domain', 'enterprise_name'] as const)
      if (typeof info.team[key] === 'string') team[key] = info.team[key];
    if (workspaceIconUrl(info.team.icon)) team.icon = info.team.icon;
  }
  team.domain ??= host.hostname.split('.')[0];

  const before = await load(ctx);
  const teamsOf = (saved: StoredAccount) => saved.workspaceConfig?.teams ?? { [saved.teamId]: saved.team };
  const sameLogin = Object.entries(before).filter(([, saved]) => saved.xoxd === xoxd);
  // Another sign-in of this member: replace it only when it holds nothing but this workspace.
  const otherLogins = Object.entries(before).filter(
    ([id, saved]) => saved.xoxd !== xoxd && (id === userId || teamsOf(saved)[teamId]?.user_id === userId),
  );
  if (otherLogins.some(([, saved]) => Object.keys(teamsOf(saved)).some((id) => id !== teamId)))
    throw new Error('This account is already saved with other workspaces. Remove it in Manage accounts to replace it.');
  const key = sameLogin[0]?.[0] ?? userId;
  let account: StoredAccount;
  if (sameLogin.length) {
    const primary = sameLogin[0]![1];
    const savedTeams: Record<string, LocalConfigTeam> = Object.assign(
      {},
      ...sameLogin.map(([, saved]) => teamsOf(saved)),
    );
    const teams = { ...savedTeams, [teamId]: { ...savedTeams[teamId], ...team } };
    account = {
      ...primary,
      team: teams[primary.teamId]!,
      updatedAt: Date.now(),
      workspaceConfig: workspaceConfigFor(
        {
          teams,
          orderedTeamIds: [
            ...sameLogin.flatMap(([, saved]) => saved.workspaceConfig?.orderedTeamIds ?? [saved.teamId]),
            teamId,
          ],
        },
        primary.teamId,
        teams[primary.teamId]!,
      ),
    };
  } else {
    account = {
      userId,
      teamId,
      enterpriseId: team.enterprise_id as string | undefined,
      team,
      xoxd,
      updatedAt: Date.now(),
    };
  }
  account.sessionCookies = await verifyWorkspaceSession(ctx, account);
  const touched = [...new Set([key, ...sameLogin.map(([id]) => id), ...otherLogins.map(([id]) => id)])];
  const snapshot = (accounts: Record<string, StoredAccount>) =>
    JSON.stringify(touched.map((id) => accounts[id] && [accounts[id].xoxd, accounts[id].updatedAt]));
  const expected = snapshot(before);
  await update(ctx, (accounts) => {
    if (snapshot(accounts) !== expected)
      throw new Error('Your saved accounts changed while this one was being added. Try again.');
    for (const id of touched) delete accounts[id];
    accounts[key] = account;
  });
  ctx.log?.('import.saved', { merged: sameLogin.length > 0, replaced: otherLogins.length > 0 });
  return summary(account);
}

function savedTeam(account: StoredAccount, teamId: string): LocalConfigTeam | undefined {
  const teams = account.workspaceConfig?.teams ?? { [account.teamId]: account.team };
  return teams[teamId] ?? Object.values(teams).find((team) => team.enterprise_id === teamId);
}

const cookieHeader = (cookies: SessionCookie[]) => cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');

function slackHost(team: LocalConfigTeam): URL {
  const host = URL.parse(team.url ?? '');
  if (
    !host ||
    host.protocol !== 'https:' ||
    !host.hostname.endsWith('.slack.com') ||
    host.username ||
    host.password ||
    host.port
  )
    throw new Error('This saved account is incomplete. Remove it and add it again.');
  return host;
}

async function loadAccount(ctx: MainCtx, accountId: unknown, teamId: unknown) {
  if (typeof accountId !== 'string' || !ID.test(accountId)) throw new Error('bad user id');
  if (typeof teamId !== 'string' || !ID.test(teamId)) throw new Error('bad team id');
  const account = (await load(ctx))[accountId];
  if (!account?.xoxd) throw new Error('saved account is unavailable');
  const team = savedTeam(account, teamId);
  if (!team?.token) throw new Error('This saved account is not in this workspace.');
  return { account, team };
}

// Slack rotates `d` now and then; a stale copy signs the saved account out.
async function keepRefreshedCookie(ctx: MainCtx, accountId: string, setCookie: string[] | undefined) {
  const fresh = setCookie
    ?.map((header) => /^d=([^;]*)/.exec(header)?.[1])
    .find((value) => value && value !== 'deleted');
  if (!fresh) return;
  await update(ctx, (accounts) => {
    const saved = accounts[accountId];
    if (!saved || saved.xoxd === fresh) return;
    saved.xoxd = fresh;
    saved.sessionCookies = saved.sessionCookies?.map((cookie) =>
      cookie.name === 'd' ? { ...cookie, value: fresh } : cookie,
    );
    ctx.log?.('send-as.cookie-refreshed', {});
  });
}

async function callAs(ctx: MainCtx, args: unknown[]): Promise<Record<string, unknown>> {
  const [accountId, teamId, method, params] = args;
  if (typeof method !== 'string' || !SEND_AS_METHODS.has(method)) throw new Error('method not allowed');
  if (!record(params)) throw new Error('bad params');
  const { account, team } = await loadAccount(ctx, accountId, teamId);
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === 'token' || typeof value !== 'string') continue;
    body.set(key, value);
  }
  body.set('token', team.token!);
  const url = new URL(`/api/${method}`, slackHost(team));
  url.searchParams.set('slack_route', `${teamId}:${team.enterprise_id ?? teamId}`);
  const response = await ctx.net.fetch(url.href, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookieHeader(accountCookies(account)),
    },
    body: body.toString(),
    signal: AbortSignal.timeout(30_000),
    redirect: 'error',
  });
  await keepRefreshedCookie(ctx, account.userId, response.setCookie);
  if (response.status === 429) return { ok: false, error: 'ratelimited' };
  let result: unknown;
  try {
    result = JSON.parse(response.body);
  } catch {
    return { ok: false, error: `http_${response.status}` };
  }
  if (!record(result) || typeof result.ok !== 'boolean') return { ok: false, error: 'bad_response' };
  return result;
}

const plugin: SlickMainPlugin = {
  id: 'AccountSwitcher',
  capabilities: ['cookies', 'secrets', 'net', 'shell'],

  ready(ctx) {
    // Covers OAuth/SSB redirects, including sign-ins completed outside the client window.
    // Never intercept the OAuth code or send the HttpOnly cookie to the renderer.
    ctx.log?.('plugin.ready', {});
    const stopCookies = ctx.cookies.onChanged((cookie, removed) => {
      if (SESSION_COOKIES.includes(cookie.name) && /(^|\.)slack\.com$/.test(cookie.domain ?? '')) {
        ctx.log?.('session.cookie-changed', { success: !removed });
        ctx.emit('session-changed');
      }
    });
    const stopSignIn = ctx.sessions.onSignIn((sender, url, options) =>
      sessionQueue(async () => {
        // A manual SSB link can arrive before the polling capture has run.
        const client = /^https:\/\/app\.slack\.com\/client(?:\/|$)/.test(sender.getURL())
          ? sender
          : ctx.sessions.clients?.(sender)[0];
        if (client) {
          const config = await client.executeJavaScript("JSON.parse(localStorage.getItem('localConfig_v2') || '{}')");
          const route = new URL(client.getURL()).pathname.split('/')[2];
          const teamId = route || config.lastActiveTeamId;
          const team = config.teams?.[teamId];
          if (teamId && validTeam(team)) {
            try {
              await capture(ctx, teamId, team, config, () =>
                client.executeJavaScript("JSON.parse(localStorage.getItem('localConfig_v2') || '{}')"),
              );
            } catch (error) {
              if (!(error instanceof InvalidSession)) throw error;
            }
          }
        }
        await ctx.sessions.navigate(
          sender,
          url,
          { action: 'reset' },
          async () => {
            for (const name of SESSION_COOKIES) await ctx.cookies.remove(SLACK_URL, name);
          },
          options,
        );
      }),
    );
    live = createLiveConnections(ctx);
    return () => {
      stopCookies();
      stopSignIn();
      live?.close();
      live = undefined;
    };
  },

  rpc: {
    async list(ctx) {
      return Object.values(await load(ctx)).map(summary);
    },

    async capture(ctx, args, sender) {
      return sessionQueue(() =>
        capture(
          ctx,
          args[0],
          args[1],
          args[2],
          args[2] !== undefined && sender.executeJavaScript
            ? () => sender.executeJavaScript("JSON.parse(localStorage.getItem('localConfig_v2') || '{}')")
            : undefined,
        ),
      );
    },

    async forget(ctx, args) {
      const [userId] = args;
      if (typeof userId !== 'string' || !ID.test(userId)) throw new Error('bad user id');
      await update(ctx, (accounts) => {
        delete accounts[userId];
      });
    },

    async switchTo(ctx, args, sender) {
      return sessionQueue(async () => {
        const [userId] = args;
        if (typeof userId !== 'string' || !ID.test(userId)) throw new Error('bad user id');
        const account = (await load(ctx))[userId];
        if (!account?.team?.token || !account.xoxd) throw new Error('saved account is unavailable');
        // Verify ONLY the saved pair. Probing a different account's live cookie
        // with this token defeats sign-in isolation and cannot un-revoke a token.
        const verifiedCookies = await verifyWorkspaceSession(ctx, account);

        const previous = await readSessionCookies(ctx);
        const restore = async (cookies: SessionCookie[]) => {
          for (const name of SESSION_COOKIES) await ctx.cookies.remove(SLACK_URL, name);
          for (const cookie of cookies)
            await ctx.cookies.set({
              ...cookie,
              url: SLACK_URL,
            });
        };
        const requestedTeam = args[1];
        const savedConfig = account.workspaceConfig;
        const teams = savedConfig?.teams ?? { [account.teamId]: account.team };
        if (requestedTeam !== undefined && (typeof requestedTeam !== 'string' || !ID.test(requestedTeam)))
          throw new Error('bad team id');
        const destination =
          typeof requestedTeam === 'string'
            ? teams[requestedTeam]
              ? requestedTeam
              : Object.keys(teams).find((id) => teams[id]!.enterprise_id === requestedTeam)
            : account.teamId;
        if (!destination) throw new Error('This saved login does not belong to the current workspace.');
        const handoff = {
          userId: account.userId,
          teamId: destination,
          team: teams[destination]!,
          ...(savedConfig
            ? { workspaceConfig: workspaceConfigFor(savedConfig, destination, teams[destination]!) }
            : {}),
        };
        await ctx.sessions.navigate(sender, `${SLACK_URL}/client/${destination}`, handoff, async () => {
          try {
            await restore(verifiedCookies);
          } catch (error) {
            try {
              await restore(previous);
            } catch {
              throw new Error('Could not restore Slack session cookies. Sign in again to recover.', { cause: error });
            }
            throw error;
          }
        });
        return handoff;
      });
    },

    callAs(ctx, args) {
      return callAs(ctx, args);
    },

    async verify(ctx, args) {
      const [userId] = args;
      if (typeof userId !== 'string' || !ID.test(userId)) throw new Error('bad user id');
      const account = (await load(ctx))[userId];
      if (!account?.team?.token || !account.xoxd) return { ok: false, error: 'This saved account is incomplete.' };
      try {
        await verifyWorkspaceSession(ctx, account);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Could not verify this account.' };
      }
    },

    async liveOpen(ctx, args) {
      const [accountId, teamId, socket] = args;
      if (!live) return false;
      const open = typeof accountId === 'string' && typeof teamId === 'string' && live.reuse(accountId, teamId);
      if (open) return open;
      const { account, team } = await loadAccount(ctx, accountId, teamId);
      const info = record(socket) ? socket : {};
      if (typeof info.url !== 'string') throw new Error('bad socket url');
      return live.open({
        accountId: account.userId,
        teamId: teamId as string,
        token: team.token!,
        cookie: cookieHeader(accountCookies(account)),
        socketUrl: info.url,
        gateway: typeof info.gateway === 'string' ? info.gateway : undefined,
        enterpriseId: typeof team.enterprise_id === 'string' ? team.enterprise_id : undefined,
      });
    },

    liveTyping(_ctx, args) {
      const [accountId, teamId, channel, threadTs] = args;
      if (![accountId, teamId, channel].every((value) => typeof value === 'string' && ID.test(value))) return false;
      if (threadTs !== undefined && (typeof threadTs !== 'string' || !/^\d+\.\d+$/.test(threadTs))) return false;
      return live?.typing(accountId as string, teamId as string, channel as string, threadTs) ?? false;
    },

    liveClose(_ctx, args) {
      const [accountId] = args;
      live?.close(typeof accountId === 'string' ? accountId : undefined);
    },

    async importTokens(ctx, args) {
      const [pairs] = args;
      if (!Array.isArray(pairs) || pairs.length > MAX_TOKEN_PAIRS || !pairs.every(isTokenPair))
        throw new Error('bad tokens');
      const results: ({ ok: true; account: AccountSummary } | { ok: false; error: string })[] = [];
      for (const pair of pairs)
        results.push(
          await importToken(ctx, pair).then(
            (account) => ({ ok: true as const, account }),
            (error: unknown) => ({
              ok: false as const,
              error: error instanceof Error ? error.message : 'Could not add this account.',
            }),
          ),
        );
      return results;
    },

    // Slack's browser sign-in hands back a magic-login link, which onSignIn turns into the switch.
    async addAccount(ctx) {
      await ctx.shell.openExternal(`${SLACK_URL}/ssb/signin`);
    },
  },
};

export default plugin;
