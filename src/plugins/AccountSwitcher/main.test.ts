import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MainCtx } from '../../shared/main.ts';
import plugin from './main.ts';

function fixture() {
  let secret: string | null = null;
  const writes: Electron.CookiesSetDetails[] = [];
  const removed: string[] = [];
  const requests: { url: string; init?: RequestInit }[] = [];
  const ctx = {
    net: {
      fetch: async (url: string, init?: RequestInit) => {
        requests.push({ url, init });
        return { status: 200, body: JSON.stringify({ ok: true, user_id: 'U123456', team_id: 'T123456' }) };
      },
    },
    sessions: {
      navigate: async (_sender: unknown, _url: string, _pending: unknown, mutate: () => Promise<void>) => mutate(),
      onSignIn: () => () => {},
    },
    cookies: {
      get: async () => ({ value: 'saved-session' }),
      set: async (details: Electron.CookiesSetDetails) => void writes.push(details),
      remove: async (_url: string, name: string) => void removed.push(name),
    },
    secrets: {
      read: async () => secret,
      write: async (_key: string, value: string) => {
        secret = value;
        return true;
      },
    },
  } as unknown as MainCtx;
  const call = async (method: string, ...args: unknown[]) =>
    plugin.rpc![method]!(ctx, args, {} as Electron.WebContents);
  return { ctx, call, writes, removed, requests };
}

const teamId = 'T123456';
const team = {
  user_id: 'U123456',
  token: 'saved-token',
  url: 'https://enterprise.slack.com/',
  enterprise_id: 'E123456',
};

test('capture and switch restore the matching cookie and complete enterprise team entry', async () => {
  const { call, writes, requests } = fixture();
  await call('capture', teamId, team);
  const result = await call('switchTo', team.user_id);
  assert.equal(requests[0]!.url, 'https://enterprise.slack.com/api/auth.test');
  assert.equal(new Headers(requests[0]!.init!.headers).get('Cookie'), 'd=saved-session');
  assert.equal(requests[0]!.init!.body, 'token=saved-token');
  assert.deepEqual(result, { userId: team.user_id, teamId, team });
  assert.equal(writes.length, 1);
  assert.equal(writes[0]!.value, 'saved-session');
  assert.equal(writes[0]!.name, 'd');
  assert.equal(writes[0]!.httpOnly, true);
});

test('expired saved credentials leave the live session untouched and keep the saved account', async () => {
  const { ctx, call, writes } = fixture();
  await call('capture', teamId, team);
  ctx.net.fetch = async () => ({ status: 200, body: '{"ok":false,"error":"token_revoked"}' });
  await assert.rejects(async () => call('switchTo', team.user_id), /token_revoked/);
  assert.deepEqual(writes, []);
  assert.equal(((await call('list')) as unknown[]).length, 1);
});

test('network and malformed auth responses do not change the active cookie', async () => {
  const { ctx, call, writes } = fixture();
  await call('capture', teamId, team);
  for (const response of [
    { status: 503, body: '' },
    { status: 200, body: 'not json' },
    { status: 200, body: '{}' },
  ]) {
    ctx.net.fetch = async () => response;
    await assert.rejects(async () => call('switchTo', team.user_id), /Could not verify/);
  }
  ctx.net.fetch = async () => {
    throw new Error('offline');
  };
  await assert.rejects(async () => call('switchTo', team.user_id), /Check your connection/);
  assert.deepEqual(writes, []);
});

test('incomplete or non-Slack API hosts cannot initiate a switch', async () => {
  const { call, writes, requests } = fixture();
  for (const url of [undefined, 'https://example.com/', 'http://enterprise.slack.com/']) {
    await assert.rejects(async () => call('capture', teamId, { ...team, url }), /incomplete/);
  }
  assert.deepEqual(requests, []);
  assert.deepEqual(writes, []);
});

test('a redirect cookie paired with stale localConfig cannot overwrite the saved main account', async () => {
  const { ctx, call, writes } = fixture();
  await call('capture', teamId, team);
  ctx.cookies.get = async () => ({ value: 'redirect-session' }) as Electron.Cookie;
  ctx.net.fetch = async (_url, init) => {
    const cookie = new Headers(init?.headers).get('Cookie');
    return {
      status: 200,
      body: JSON.stringify(
        cookie === 'd=saved-session' ? { ok: true, user_id: team.user_id } : { ok: false, error: 'invalid_auth' },
      ),
    };
  };
  await assert.rejects(async () => call('capture', teamId, team), /invalid_auth/);
  await call('switchTo', team.user_id);
  assert.equal(writes[0]!.value, 'saved-session');
});

test('the server identity must match before capturing an account', async () => {
  const { ctx, call } = fixture();
  ctx.net.fetch = async () => ({ status: 200, body: '{"ok":true,"user_id":"U654321"}' });
  await assert.rejects(async () => call('capture', teamId, team), /does not match/);
  assert.deepEqual(await call('list'), []);
});

test('a cookie changed during capture is not saved', async () => {
  const { ctx, call } = fixture();
  ctx.net.fetch = async () => {
    ctx.cookies.get = async () => ({ value: 'changed-session' }) as Electron.Cookie;
    return { status: 200, body: JSON.stringify({ ok: true, user_id: team.user_id }) };
  };
  await assert.rejects(async () => call('capture', teamId, team), /session changed/);
  assert.deepEqual(await call('list'), []);
});

test('a freshly signed-in test account is saved alongside the main account', async () => {
  const { ctx, call } = fixture();
  await call('capture', teamId, team);
  ctx.cookies.get = async () => ({ value: 'test-session' }) as Electron.Cookie;
  ctx.net.fetch = async () => ({ status: 200, body: '{"ok":true,"user_id":"U654321"}' });
  await call('capture', teamId, { ...team, user_id: 'U654321', token: 'test-token' });
  assert.deepEqual(((await call('list')) as { userId: string }[]).map((account) => account.userId).toSorted(), [
    'U123456',
    'U654321',
  ]);
});

test('rejected saved credentials are never probed with another account’s live cookies', async () => {
  const { ctx, call, writes } = fixture();
  await call('capture', teamId, team);
  ctx.cookies.get = async () => {
    throw new Error('must not read the other session');
  };
  const cookies: (string | null)[] = [];
  ctx.net.fetch = async (_url, init) => {
    cookies.push(new Headers(init?.headers).get('Cookie'));
    return { status: 200, body: '{"ok":false,"error":"invalid_auth"}' };
  };
  await assert.rejects(() => call('switchTo', team.user_id), /invalid_auth/);
  assert.deepEqual(cookies, ['d=saved-session']);
  assert.deepEqual(writes, []);
});

test('stale companion cookies retry only the saved pair and restore only the verified cookies', async () => {
  const { ctx, call, writes, requests } = fixture();
  ctx.cookies.get = async ({ name }) =>
    ({
      name,
      value: name === 'd' ? 'saved-session' : `saved-${name}`,
      domain: '.slack.com',
      path: '/',
    }) as Electron.Cookie;
  await call('capture', teamId, team);
  requests.length = 0;
  ctx.net.fetch = async (url, init) => {
    requests.push({ url, init });
    const cookie = new Headers(init?.headers).get('Cookie');
    return {
      status: 200,
      body: JSON.stringify(
        cookie === 'd=saved-session' ? { ok: true, user_id: team.user_id } : { ok: false, error: 'invalid_auth' },
      ),
    };
  };
  await call('switchTo', team.user_id);
  assert.deepEqual(
    requests.map(({ init }) => new Headers(init?.headers).get('Cookie')),
    ['d=saved-session; d-s=saved-d-s; uc=saved-uc', 'd=saved-session'],
  );
  assert.deepEqual(
    writes.map(({ name, value }) => [name, value]),
    [['d', 'saved-session']],
  );
});

test('saved-pair companion retry cannot bypass identity checks or use live cookies', async () => {
  for (const retryResult of [
    { ok: false, error: 'invalid_auth' },
    { ok: true, user_id: 'U654321' },
  ]) {
    const { ctx, call, writes } = fixture();
    ctx.cookies.get = async ({ name }) => ({ name, value: `saved-${name}` }) as Electron.Cookie;
    await call('capture', teamId, team);
    ctx.cookies.get = async () => {
      throw new Error('must not read active cookies');
    };
    const headers: (string | null)[] = [];
    ctx.net.fetch = async (_url, init) => {
      headers.push(new Headers(init?.headers).get('Cookie'));
      assert.equal(init?.body, 'token=saved-token');
      return {
        status: 200,
        body: JSON.stringify(headers.length === 1 ? { ok: false, error: 'invalid_auth' } : retryResult),
      };
    };
    await assert.rejects(() => call('switchTo', team.user_id), /invalid_auth|does not match/);
    assert.deepEqual(headers, ['d=saved-d; d-s=saved-d-s; uc=saved-uc', 'd=saved-d']);
    assert.deepEqual(writes, []);
  }
});

test('wrong identity and revoked credentials cannot initiate a session transition', async () => {
  const { ctx, call, writes } = fixture();
  await call('capture', teamId, team);
  ctx.sessions.navigate = async () => {
    throw new Error('must not navigate');
  };
  for (const result of [
    { ok: true, user_id: 'U654321' },
    { ok: false, error: 'token_revoked' },
  ]) {
    ctx.net.fetch = async () => ({ status: 200, body: JSON.stringify(result) });
    await assert.rejects(() => call('switchTo', team.user_id), /does not match|token_revoked/);
  }
  assert.deepEqual(writes, []);
});

test('OAuth cookie changes emit only a credential-free notification and dispose cleanly', async () => {
  const { ctx } = fixture();
  let listener!: (cookie: Electron.Cookie, removed: boolean) => void;
  let disposed = false;
  const events: unknown[][] = [];
  ctx.cookies.onChanged = (cb) => {
    listener = cb;
    return () => {
      disposed = true;
    };
  };
  ctx.emit = (...args) => {
    events.push(args);
  };
  const dispose = await plugin.ready!(ctx);
  listener({ name: 'd', domain: '.slack.com', value: 'secret' } as Electron.Cookie, false);
  listener({ name: 'd-s', domain: '.slack.com', value: 'secret-signature' } as Electron.Cookie, false);
  listener({ name: 'uc', domain: '.slack.com', value: 'secret-users' } as Electron.Cookie, false);
  listener({ name: 'other', domain: '.slack.com' } as Electron.Cookie, false);
  listener({ name: 'd', domain: 'not-slack.com' } as Electron.Cookie, false);
  assert.deepEqual(events, [['session-changed'], ['session-changed'], ['session-changed']]);
  if (typeof dispose === 'function') await dispose();
  assert.equal(disposed, true);
});

test('manual SSB sign-in captures the old session before requesting isolated sign-in', async () => {
  const { ctx, call, removed } = fixture();
  let signIn!: Parameters<MainCtx['sessions']['onSignIn']>[0];
  ctx.cookies.onChanged = () => () => {};
  ctx.sessions.onSignIn = (handler) => {
    signIn = handler;
    return () => {};
  };
  const steps: string[] = [];
  ctx.sessions.navigate = async (_sender, url, pending, mutate, options) => {
    assert.equal(((await call('list')) as unknown[]).length, 1);
    assert.equal(url, 'https://app.slack.com/ssb/redirect?code=private');
    assert.deepEqual(pending, { action: 'reset' });
    assert.deepEqual(options, { httpReferrer: 'https://auth.hackclub.com/' });
    steps.push('park');
    await mutate();
  };
  await plugin.ready!(ctx);
  const sender = {
    getURL: () => 'https://app.slack.com/client/T123456',
    executeJavaScript: async () => ({ teams: { [teamId]: team } }),
  } as unknown as Electron.WebContents;
  await signIn(sender, 'https://app.slack.com/ssb/redirect?code=private', {
    httpReferrer: 'https://auth.hackclub.com/',
  });
  assert.deepEqual(steps, ['park']);
  assert.deepEqual(removed, ['d', 'd-s', 'uc']);
});

test('SSB companion cookies are preserved, verified and restored without the other login cookies', async () => {
  const { ctx, call, writes, removed } = fixture();
  let active = new Map<string, string>([
    ['d', 'test-d'],
    ['d-s', 'test-signature'],
    ['uc', 'test-users'],
  ]);
  ctx.cookies.get = async ({ name }) =>
    active.has(name!)
      ? ({
          name: name!,
          value: active.get(name!)!,
          domain: '.slack.com',
          path: '/',
          secure: true,
          httpOnly: true,
        } as Electron.Cookie)
      : null;
  ctx.net.fetch = async (_url, init) => {
    assert.equal(new Headers(init?.headers).get('Cookie'), 'd=test-d; d-s=test-signature; uc=test-users');
    return { status: 200, body: JSON.stringify({ ok: true, user_id: team.user_id }) };
  };
  await call('capture', teamId, team);
  active = new Map([
    ['d', 'main-d'],
    ['d-s', 'main-signature'],
    ['uc', 'main-users'],
  ]);
  await call('switchTo', team.user_id);
  assert.deepEqual(removed, ['d', 'd-s', 'uc']);
  assert.deepEqual(
    writes.map(({ name, value }) => [name, value]),
    [
      ['d', 'test-d'],
      ['d-s', 'test-signature'],
      ['uc', 'test-users'],
    ],
  );
});

test('a partial cookie restoration failure rolls back to the active SSB session', async () => {
  const { ctx, call, writes } = fixture();
  await call('capture', teamId, team);
  ctx.cookies.get = async ({ name }) =>
    ({ name: name!, value: `current-${name}`, domain: '.slack.com' }) as Electron.Cookie;
  let failed = false;
  ctx.cookies.set = async (cookie) => {
    if (!failed) {
      failed = true;
      throw new Error('set failed');
    }
    writes.push(cookie);
  };
  await assert.rejects(async () => call('switchTo', team.user_id), /set failed/);
  assert.deepEqual(
    writes.map(({ name, value }) => [name, value]),
    [
      ['d', 'current-d'],
      ['d-s', 'current-d-s'],
      ['uc', 'current-uc'],
    ],
  );
});

test('cookie failures reject switching instead of returning a reload handoff', async () => {
  const { ctx, call } = fixture();
  await call('capture', teamId, team);
  let failed = false;
  ctx.cookies.set = async () => {
    if (!failed) {
      failed = true;
      throw new Error('cookie rejected');
    }
  };
  await assert.rejects(async () => call('switchTo', team.user_id), /cookie rejected/);
});

test('adding an account opens browser sign-in and leaves the current session alone', async () => {
  const { ctx, call, removed } = fixture();
  await call('capture', teamId, team);
  ctx.sessions.navigate = async () => assert.fail('adding an account must not sign you out');
  const opened: string[] = [];
  ctx.shell = { openExternal: async (url) => void opened.push(url) };
  await call('addAccount');
  assert.deepEqual(opened, ['https://app.slack.com/ssb/signin']);
  assert.deepEqual(removed, []);
  assert.equal(((await call('list')) as unknown[]).length, 1);
});

test('saved summaries label cross-workspace accounts without exposing credentials', async () => {
  const { call } = fixture();
  await call('capture', teamId, { ...team, name: 'Hack Club' });
  const [account] = (await call('list')) as Record<string, unknown>[];
  assert.equal(account!.label, 'Hack Club · U123456');
  assert.equal(account!.token, undefined);
  assert.equal(account!.xoxd, undefined);
  assert.equal(account!.team, undefined);
});

const secondTeamId = 'T654321';
const secondTeam = { user_id: 'U654321', token: 'second-token', url: team.url };
const workspaceSet = {
  teams: { [teamId]: team, [secondTeamId]: secondTeam },
  orderedTeamIds: [secondTeamId, teamId],
  lastActiveTeamId: teamId,
};
function workspaceFixture() {
  const f = fixture();
  f.ctx.net.fetch = async (url, init) => {
    f.requests.push({ url, init });
    const second = String(init?.body) === 'token=second-token';
    return {
      status: 200,
      body: JSON.stringify({
        ok: true,
        user_id: second ? secondTeam.user_id : team.user_id,
        team_id: second ? secondTeamId : teamId,
      }),
    };
  };
  return f;
}

test('one login preserves multiple workspace member IDs, ordering and target workspace on restore', async () => {
  const { ctx, call, requests, writes } = workspaceFixture();
  await call('capture', teamId, team, workspaceSet);
  const initial = (await call('list')) as { userId: string; workspaces: Record<string, { userId: string }> }[];
  assert.equal(initial.length, 1);
  assert.equal(initial[0]!.workspaces[secondTeamId]!.userId, secondTeam.user_id);
  const saved = (await call('capture', secondTeamId, secondTeam, {
    ...workspaceSet,
    lastActiveTeamId: secondTeamId,
  })) as { userId: string };
  assert.equal(saved.userId, team.user_id); // stable saved login ID, not a duplicate for another workspace
  assert.equal(((await call('list')) as unknown[]).length, 1);
  let restored: unknown;
  ctx.sessions.navigate = async (_sender, url, pending, mutate) => {
    assert.equal(url, `https://app.slack.com/client/${teamId}`);
    restored = pending;
    await mutate();
  };
  await call('switchTo', saved.userId, teamId);
  assert.deepEqual(restored, { userId: saved.userId, teamId, team, workspaceConfig: workspaceSet });
  assert.ok(requests.every(({ init }) => new Headers(init?.headers).get('Cookie') === 'd=saved-session'));
  assert.equal(writes.length, 1);
  assert.equal(JSON.stringify(initial).includes('second-token'), false);
});

test('another account in the same workspace cannot inherit the first login’s other workspaces', async () => {
  const { ctx, call } = workspaceFixture();
  await call('capture', teamId, team, workspaceSet);
  ctx.cookies.get = async () => ({ value: 'different-login' }) as Electron.Cookie;
  ctx.net.fetch = async () => ({
    status: 200,
    body: JSON.stringify({ ok: true, user_id: 'U999999', team_id: teamId }),
  });
  const other = { ...team, user_id: 'U999999', token: 'other-login-token' };
  const singleton = { teams: { [teamId]: other }, orderedTeamIds: [teamId], lastActiveTeamId: teamId };
  await call('capture', teamId, other, singleton);
  assert.equal(((await call('list')) as unknown[]).length, 2);
  const handoff = (await call('switchTo', other.user_id, teamId)) as { workspaceConfig: unknown };
  assert.deepEqual(handoff.workspaceConfig, singleton);
  await assert.rejects(() => call('switchTo', other.user_id, secondTeamId), /does not belong/);
});

test('wrong identity, wrong workspace and missing workspace proof cannot replace a saved workspace set', async () => {
  const { ctx, call, writes } = workspaceFixture();
  await call('capture', teamId, team, workspaceSet);
  const saved = await call('list');
  for (const result of [
    { ok: true, user_id: secondTeam.user_id, team_id: 'TWRONG00' },
    { ok: true, user_id: 'UWRONG00', team_id: secondTeamId },
    { ok: true, user_id: secondTeam.user_id },
    { ok: false, error: 'token_revoked' },
  ]) {
    ctx.net.fetch = async (_url, init) => ({
      status: 200,
      body: JSON.stringify(
        String(init?.body) === 'token=second-token' ? result : { ok: true, user_id: team.user_id, team_id: teamId },
      ),
    });
    await assert.rejects(() => call('capture', teamId, team, workspaceSet), /does not match|token_revoked/);
    await assert.rejects(() => call('switchTo', team.user_id), /does not match|token_revoked/);
    assert.deepEqual(await call('list'), saved);
    assert.deepEqual(writes, []);
  }
});

test('companion fallback rechecks the entire workspace set with the saved d cookie', async () => {
  const { ctx, call } = workspaceFixture();
  ctx.cookies.get = async ({ name }) =>
    ({ name, value: name === 'd' ? 'saved-session' : `saved-${name}` }) as Electron.Cookie;
  const probes: [string, string | null][] = [];
  ctx.net.fetch = async (_url, init) => {
    const token = String(init?.body);
    const cookie = new Headers(init?.headers).get('Cookie');
    probes.push([token, cookie]);
    const second = token === 'token=second-token';
    return {
      status: 200,
      body: JSON.stringify(
        second && cookie !== 'd=saved-session'
          ? { ok: false, error: 'invalid_auth' }
          : { ok: true, user_id: second ? secondTeam.user_id : team.user_id, team_id: second ? secondTeamId : teamId },
      ),
    };
  };
  await call('capture', teamId, team, workspaceSet);
  assert.deepEqual(probes, [
    ['token=saved-token', 'd=saved-session; d-s=saved-d-s; uc=saved-uc'],
    ['token=second-token', 'd=saved-session; d-s=saved-d-s; uc=saved-uc'],
    ['token=saved-token', 'd=saved-session'],
    ['token=second-token', 'd=saved-session'],
  ]);
});

test('configuration changes during verification leave the saved set untouched', async () => {
  const { ctx, call } = workspaceFixture();
  await call('capture', teamId, team, workspaceSet);
  const saved = await call('list');
  const sender = {
    executeJavaScript: async () => ({ ...workspaceSet, orderedTeamIds: [teamId, secondTeamId] }),
  } as unknown as Electron.WebContents;
  await assert.rejects(
    async () => plugin.rpc!.capture!(ctx, [teamId, team, workspaceSet], sender),
    /workspace list changed/,
  );
  assert.deepEqual(await call('list'), saved);
});

test('native hidden-window sign-in saves the outgoing client’s full workspace set', async () => {
  const { ctx, call } = workspaceFixture();
  let signIn!: Parameters<MainCtx['sessions']['onSignIn']>[0];
  ctx.cookies.onChanged = () => () => {};
  ctx.sessions.onSignIn = (handler) => {
    signIn = handler;
    return () => {};
  };
  const client = {
    getURL: () => `https://app.slack.com/client/${teamId}`,
    executeJavaScript: async () => workspaceSet,
  } as unknown as Electron.WebContents;
  ctx.sessions.clients = () => [client];
  const hidden = { getURL: () => '' } as unknown as Electron.WebContents;
  ctx.sessions.navigate = async (sender, _url, _pending, mutate) => {
    assert.equal(sender, hidden);
    assert.equal(((await call('list')) as unknown[]).length, 1);
    await mutate();
  };
  await plugin.ready!(ctx);
  await signIn(hidden, 'https://slack.com/api/auth.loginMagic?code=private');
  const accounts = (await call('list')) as { workspaces: object }[];
  assert.deepEqual(Object.keys(accounts[0]!.workspaces), [teamId, secondTeamId]);
});

test('legacy single-workspace records remain switchable without copying the live workspace list', async () => {
  const { call } = fixture();
  await call('capture', teamId, team);
  const handoff = (await call('switchTo', team.user_id)) as { workspaceConfig?: unknown };
  assert.equal(handoff.workspaceConfig, undefined);
});

test('Enterprise Grid alias and concrete workspace are validated without conflating their IDs', async () => {
  const { ctx, call } = fixture();
  const enterpriseId = 'E123456';
  const root = { ...team, id: enterpriseId };
  const config = {
    teams: { [enterpriseId]: root, [teamId]: team },
    orderedTeamIds: [enterpriseId],
    lastActiveTeamId: enterpriseId,
  };
  ctx.net.fetch = async () => ({
    status: 200,
    body: JSON.stringify({ ok: true, user_id: team.user_id, team_id: teamId }),
  });
  await call('capture', enterpriseId, root, config);
  const handoff = (await call('switchTo', team.user_id, teamId)) as { workspaceConfig: { orderedTeamIds: string[] } };
  assert.deepEqual(handoff.workspaceConfig.orderedTeamIds, [enterpriseId, teamId]);
});

test('capturing a legacy singleton cannot discard another saved workspace in the same cookie session', async () => {
  const { call } = workspaceFixture();
  await call('capture', teamId, team);
  await call('capture', secondTeamId, secondTeam);
  assert.equal(((await call('list')) as unknown[]).length, 1);
  await call('capture', teamId, team, {
    teams: { [teamId]: team },
    orderedTeamIds: [teamId],
    lastActiveTeamId: teamId,
  });
  const handoff = (await call('switchTo', team.user_id)) as { workspaceConfig: { teams: object } };
  assert.deepEqual(Object.keys(handoff.workspaceConfig.teams), [teamId, secondTeamId]);
});

test('cookie rotation from a secondary workspace keeps one login without borrowing the old cookie', async () => {
  const { ctx, call, requests } = workspaceFixture();
  await call('capture', teamId, team, workspaceSet);
  ctx.cookies.get = async () => ({ value: 'rotated-session' }) as Electron.Cookie;
  requests.length = 0;
  const saved = (await call('capture', secondTeamId, secondTeam, workspaceSet)) as { userId: string };
  assert.equal(saved.userId, team.user_id);
  assert.equal(((await call('list')) as unknown[]).length, 1);
  assert.ok(requests.every(({ init }) => new Headers(init?.headers).get('Cookie') === 'd=rotated-session'));
});

test('unverified enterprise-only captures leave legacy credentials saved', async () => {
  const { ctx, call } = fixture();
  const enterpriseId = 'E123456';
  await call('capture', enterpriseId, team);
  const previous = await call('list');
  const onlyEnterprise = {
    teams: { [enterpriseId]: team },
    orderedTeamIds: [enterpriseId],
    lastActiveTeamId: enterpriseId,
  };
  await assert.rejects(() => call('capture', enterpriseId, team, onlyEnterprise), /does not match this workspace/);
  assert.deepEqual(await call('list'), previous);
  ctx.net.fetch = async () => ({
    status: 200,
    body: JSON.stringify({ ok: true, user_id: team.user_id, team_id: teamId, enterprise_id: enterpriseId }),
  });
  await call('capture', enterpriseId, team, onlyEnterprise);
});

test('workspace summaries include safe saved icons without sending the workspace tokens', async () => {
  const { call } = fixture();
  const image = 'https://avatars.slack-edge.com/workspace-icon.png';
  await call('capture', teamId, { ...team, icon: { image_68: image } });
  const accounts = (await call('list')) as { workspaces: Record<string, { iconUrl: string }> }[];
  assert.equal(accounts[0]!.workspaces[teamId]!.iconUrl, image);
  assert.equal(JSON.stringify(accounts).includes(team.token), false);
});

test('token import verifies with the pasted pair, saves the account and never touches the live session', async () => {
  const { ctx, call, writes, removed, requests } = fixture();
  ctx.net.fetch = async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    const token = new URLSearchParams(String(init?.body)).get('token');
    const cookie = new Headers(init?.headers).get('Cookie');
    if (token !== 'xoxc-1-2-3' || cookie !== 'd=xoxd-a%2Fb%3D')
      return { status: 200, body: '{"ok":false,"error":"invalid_auth"}' };
    if (url.endsWith('/team.info'))
      return {
        status: 200,
        body: JSON.stringify({
          ok: true,
          team: { id: 'T999999', name: 'Other', domain: 'other', icon: { image_68: 'https://a.slack-edge.com/i.png' } },
        }),
      };
    return {
      status: 200,
      body: JSON.stringify({
        ok: true,
        url: 'https://other.slack.com/',
        team: 'Other',
        team_id: 'T999999',
        user_id: 'U999999',
      }),
    };
  };
  const results = (await call('importTokens', [
    { xoxc: 'xoxc-1-2-3', xoxd: 'xoxd-a/b=' },
    { xoxc: 'xoxc-9-9-9', xoxd: 'xoxd-a/b=' },
  ])) as { ok: boolean; account?: { userId: string; label: string; workspaces: object }; error?: string }[];
  assert.equal(results[0]!.ok, true);
  assert.equal(results[0]!.account!.userId, 'U999999');
  assert.equal(results[0]!.account!.label, 'Other · U999999');
  assert.equal(JSON.stringify(results[0]).includes('xoxc'), false);
  assert.equal(results[1]!.ok, false);
  assert.match(results[1]!.error!, /rejected/);
  assert.equal(requests[0]!.url, 'https://app.slack.com/api/auth.test');
  assert.ok(requests.some((request) => request.url === 'https://other.slack.com/api/auth.test'));
  assert.deepEqual(writes, []);
  assert.deepEqual(removed, []);

  const result = (await call('switchTo', 'U999999')) as { team: Record<string, unknown> };
  assert.equal(result.team.token, 'xoxc-1-2-3');
  assert.equal(result.team.domain, 'other');
  assert.equal((writes as Electron.CookiesSetDetails[])[0]!.value, 'xoxd-a%2Fb%3D');
});

test('token import rejects malformed input before any request', async () => {
  const { call, requests } = fixture();
  for (const pairs of [null, [{ xoxc: 'xoxp-1', xoxd: 'xoxd-1' }], [{ xoxc: 'xoxc-1' }]])
    await assert.rejects(async () => call('importTokens', pairs), /bad tokens/);
  assert.deepEqual(requests, []);
});

type Identity = { cookie: string; team_id: string; user_id: string; url: string; enterprise_id?: string };
function slackFor(identities: Record<string, Identity>) {
  return async (url: string, init?: RequestInit) => {
    const token = new URLSearchParams(String(init?.body)).get('token') ?? '';
    const cookie = new Headers(init?.headers).get('Cookie');
    const who = identities[token];
    if (!who || cookie !== `d=${who.cookie}`) return { status: 200, body: '{"ok":false,"error":"invalid_auth"}' };
    if (url.endsWith('/team.info'))
      return { status: 200, body: JSON.stringify({ ok: true, team: { id: who.team_id } }) };
    return { status: 200, body: JSON.stringify({ ok: true, team: 'Grid', ...who }) };
  };
}
type Imported = {
  ok: boolean;
  account?: { userId: string; workspaces: Record<string, { userId: string }> };
  error?: string;
};

test('merging keeps the saved key and order and reverifies the whole login', async () => {
  const { ctx, call } = fixture();
  ctx.cookies.get = async () => ({ value: 'xoxd-same' }) as Electron.Cookie;
  ctx.net.fetch = slackFor({
    'saved-token': { cookie: 'xoxd-same', team_id: teamId, user_id: team.user_id, url: team.url },
    'xoxc-2-2-2': { cookie: 'xoxd-same', team_id: 'T222222', user_id: 'U222222', url: 'https://second.slack.com/' },
  });
  await call('capture', teamId, team);
  const [result] = (await call('importTokens', [{ xoxc: 'xoxc-2-2-2', xoxd: 'xoxd-same' }])) as Imported[];
  assert.equal(result!.ok, true, result!.error);
  assert.equal(result!.account!.userId, team.user_id);
  assert.deepEqual(Object.keys(result!.account!.workspaces), [teamId, 'T222222']);
  assert.equal(((await call('list')) as unknown[]).length, 1);
  const handoff = (await call('switchTo', team.user_id, 'T222222')) as { team: { token: string } };
  assert.equal(handoff.team.token, 'xoxc-2-2-2');
});

test('a new sign-in replaces a single-workspace login but never one with other workspaces', async () => {
  const { ctx, call } = fixture();
  const identities: Record<string, Identity> = {
    'saved-token': { cookie: 'saved-session', team_id: teamId, user_id: team.user_id, url: team.url },
    'xoxc-3-3-3': {
      cookie: 'xoxd-new',
      team_id: teamId,
      user_id: team.user_id,
      url: team.url,
      enterprise_id: 'E123456',
    },
  };
  ctx.net.fetch = slackFor(identities);
  await call('capture', teamId, team);
  const [refreshed] = (await call('importTokens', [{ xoxc: 'xoxc-3-3-3', xoxd: 'xoxd-new' }])) as Imported[];
  assert.equal(refreshed!.ok, true, refreshed!.error);
  const handoff = (await call('switchTo', team.user_id)) as { team: { token: string; enterprise_id?: string } };
  assert.equal(handoff.team.token, 'xoxc-3-3-3');
  assert.equal(handoff.team.enterprise_id, 'E123456');

  identities['xoxc-4-4-4'] = { cookie: 'xoxd-new', team_id: 'T444444', user_id: team.user_id, url: team.url };
  assert.equal(((await call('importTokens', [{ xoxc: 'xoxc-4-4-4', xoxd: 'xoxd-new' }])) as Imported[])[0]!.ok, true);
  identities['xoxc-5-5-5'] = { cookie: 'xoxd-newer', team_id: teamId, user_id: team.user_id, url: team.url };
  const [refused] = (await call('importTokens', [{ xoxc: 'xoxc-5-5-5', xoxd: 'xoxd-newer' }])) as Imported[];
  assert.match(refused!.error!, /already saved with other workspaces/);
  const [saved] = (await call('list')) as { workspaces: object }[];
  assert.deepEqual(Object.keys(saved!.workspaces), [teamId, 'T444444']);
});

test('an import does not overwrite saved accounts that changed while it was verifying', async () => {
  const { ctx, call } = fixture();
  const fetch = slackFor({
    'xoxc-6-6-6': { cookie: 'xoxd-six', team_id: 'T666666', user_id: 'U666666', url: 'https://six.slack.com/' },
  });
  let raced = false;
  ctx.net.fetch = async (url, init) => {
    if (url === 'https://six.slack.com/api/auth.test' && !raced) {
      raced = true;
      const other = {
        userId: 'U666666',
        teamId: 'T666666',
        team: { user_id: 'U666666', token: 'x' },
        xoxd: 'other',
        updatedAt: 1,
      };
      await ctx.secrets.write('accounts', JSON.stringify({ U666666: other }));
    }
    return fetch(url, init);
  };
  const [result] = (await call('importTokens', [{ xoxc: 'xoxc-6-6-6', xoxd: 'xoxd-six' }])) as Imported[];
  assert.match(result!.error ?? '', /changed while this one was being added/);
  const [kept] = (await call('list')) as { userId: string; teamId: string }[];
  assert.equal(raced, true);
  assert.equal(kept!.teamId, 'T666666');
  assert.equal(((await call('list')) as unknown[]).length, 1);
});
