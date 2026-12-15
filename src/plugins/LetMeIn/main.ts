// Privileged half: the session cookie is HttpOnly, so only this process can set it. The helper's
// session secret is read here and never sent to the renderer.
import type { MainCtx, SlickMainPlugin } from '$slick';

// the helper runs as a launchd job (letmein.fish install) that starts it on demand
const HELPER = 'http://127.0.0.1:47831';
const LAUNCHER = 'http://127.0.0.1:47830';
const HEADERS = { 'x-letmein': '1' };
const SLACK_URL = 'https://app.slack.com';
const COOKIE_DOMAIN = '.slack.com';
// the Hack Club enterprise grid, the session this plugin keeps alive
const TEAM_ID = 'E09V59WQY1E';

type HelperTeam = { teamId: string; token: string; url?: string; name?: string; userId?: string };
type HelperSession = { xoxd: string; teams: HelperTeam[]; error?: string };
export type SignInResult = {
  teamId: string;
  userId?: string;
  team: { id: string; token: string; url: string; name?: string; user_id?: string };
};

const post = async <T>(url: string): Promise<T> => {
  const res = await fetch(url, { method: 'POST', headers: HEADERS });
  return (await res.json()) as T;
};

async function helperSession(): Promise<HelperSession> {
  try {
    return await post<HelperSession>(`${HELPER}/signin`);
  } catch {
    await post(`${LAUNCHER}/start`).catch(() => {
      throw new Error('Helper is not running (run letmein.fish install)');
    });
    return post<HelperSession>(`${HELPER}/signin`);
  }
}

async function signIn(ctx: MainCtx): Promise<SignInResult> {
  const session = await helperSession();
  if (session.error) throw new Error(session.error);
  const team = session.teams.find((t) => t.teamId === TEAM_ID && t.url);
  if (!team?.url || !team.token) throw new Error('The helper returned no workspace token');

  await ctx.cookies.set({
    url: SLACK_URL,
    name: 'd',
    value: session.xoxd,
    domain: COOKIE_DOMAIN,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    expirationDate: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600,
  });
  return {
    teamId: team.teamId,
    userId: team.userId,
    team: { id: team.teamId, token: team.token, url: team.url, name: team.name, user_id: team.userId },
  };
}

const plugin: SlickMainPlugin = {
  id: 'LetMeIn',
  capabilities: ['cookies', 'net'],
  rpc: {
    // Returns the workspace token and metadata, never the session secret.
    signIn: (ctx) => signIn(ctx),
  },
};

export default plugin;
