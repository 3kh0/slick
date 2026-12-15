// Notices when the Hack Club Slack session has expired and signs you back in with a passkey
// through the local helper. The session cookie is set by the privileged half (main.ts).

import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

const SLACK_URL = 'https://app.slack.com';
// the helper's own address, only used to ask it to shut down
const HELPER = 'http://127.0.0.1:47831';
const HEADERS = { 'x-letmein': '1' };
// the socket can error often, and a sign-in that didn't stick must not reload in a loop
const CHECK_COOLDOWN_MS = 30_000;
const AUTO_COOLDOWN_MS = 2 * 60_000;
// a config change restarts the plugin, which must not take the helper down with it
const SHUTDOWN_DELAY_MS = 3000;
const SIGNED_OUT = /^(invalid_auth|not_authed|token_revoked|token_expired|account_inactive)$/;
// the Hack Club enterprise grid, the session this plugin keeps alive
const TEAM_ID = 'E09V59WQY1E';
// the key Slick's account handoff reads on the next boot (src/app/api/accounts.ts)
const PENDING_SWITCH_KEY = 'slick:pendingAccountSwitch';
const TOAST_KEY = 'slick:letmein:resigned';
const ATTEMPT_KEY = 'slick:letmein:attempt';

type SignInResult = {
  teamId: string;
  userId?: string;
  team: { id: string; token: string; url: string; name?: string; user_id?: string };
};

export default class LetMeIn extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'rtm', 'modal'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['autoSignIn'];

  private prompting = false;
  private lastCheck = 0;
  private shutdownTimer: ReturnType<typeof setTimeout> | undefined;

  start() {
    clearTimeout(this.shutdownTimer);
    // Slack's desktop app opens the sign-in page in the browser once the session is gone; skip that
    this.api.redux.patchThunk(
      'startWorkspaceSignIn',
      (original: (...args: unknown[]) => unknown) =>
        (...args: unknown[]) =>
          this.sessionMissing() ? () => {} : original(...args),
    );
    this.announceResignIn().catch((e) => this.log('Toast failed', e));
    // Slack drops a dead team and reloads before any socket event fires, so look at what it kept
    this.safeCheck();
    // a dead session shows up as the socket dropping, so only then ask Slack whether the session is still good
    for (const type of ['goodbye', 'error', 'account_inactive']) {
      this.api.rtm.on(type, () => this.safeCheck());
    }
    window.addEventListener('online', () => this.safeCheck(), { signal: this.api.signal });
  }

  /** the helper only runs while the plugin does */
  stop() {
    clearTimeout(this.shutdownTimer);
    this.shutdownTimer = setTimeout(() => {
      this.api.fetch(`${HELPER}/shutdown`, { method: 'POST', headers: HEADERS }).catch(() => {});
    }, SHUTDOWN_DELAY_MS);
  }

  private safeCheck() {
    this.check().catch((e) => this.log('Check failed', e));
  }

  private async check(): Promise<void> {
    if (this.prompting || Date.now() - this.lastCheck < CHECK_COOLDOWN_MS) return;
    this.lastCheck = Date.now();
    this.prompting = true;
    try {
      if (!(await this.signedOut())) return;
      if (this.config.autoSignIn && !this.recentlyTried()) await this.attempt();
      else await this.prompt();
    } finally {
      this.prompting = false;
    }
  }

  private recentlyTried(): boolean {
    return Date.now() - Number(localStorage.getItem(ATTEMPT_KEY)) < AUTO_COOLDOWN_MS;
  }

  /** Slack removes a team from its saved config once the session died */
  private sessionMissing(): boolean {
    try {
      const saved = JSON.parse(localStorage.getItem('localConfig_v2') ?? '{}');
      return !saved.teams?.[TEAM_ID]?.token;
    } catch {
      return false;
    }
  }

  private async signedOut(): Promise<boolean> {
    try {
      // auth.test needs the client token, a bare cookie always answers not_authed
      const saved = JSON.parse(localStorage.getItem('localConfig_v2') ?? '{}');
      const team = saved.teams?.[TEAM_ID];
      // Slack removes a team whose session died
      if (!team?.token || !team.url) return true;
      const res = await fetch(new URL('api/auth.test', team.url).href, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `token=${encodeURIComponent(team.token)}`,
        signal: this.api.signal,
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      return !json.ok && !!json.error && SIGNED_OUT.test(json.error);
    } catch {
      return false;
    }
  }

  private async prompt(): Promise<void> {
    const confirmed = await this.api.modal.confirm({
      title: 'You were signed out',
      body: 'Your Slack session expired.',
      confirmText: 'Sign back in',
      cancelText: 'Not now',
    });
    if (!confirmed || this.api.signal.aborted) return;
    await this.attempt();
  }

  private async attempt(): Promise<void> {
    try {
      localStorage.setItem(ATTEMPT_KEY, String(Date.now()));
      await this.signIn();
    } catch (e) {
      await this.api.modal.alert({
        title: "Couldn't sign back in",
        body: `${e instanceof Error ? e.message : e}. If the helper can't start, run letmein.fish install.`,
      });
    }
  }

  /** The main half sets the cookie; this only hands the workspace config over and reloads. */
  private async signIn(): Promise<void> {
    const result = await this.api.main.call<SignInResult>('signIn');
    const saved = JSON.parse(localStorage.getItem('localConfig_v2') ?? '{}');
    const previous = saved.teams?.[result.teamId] ?? {};
    localStorage.setItem(
      PENDING_SWITCH_KEY,
      JSON.stringify({
        userId: result.userId,
        teamId: result.teamId,
        team: { ...previous, ...result.team },
      }),
    );
    localStorage.setItem(TOAST_KEY, '1');
    location.assign(`${SLACK_URL}/client/${result.teamId}`);
  }

  /** after the reload from a sign-in, say so for 5 seconds */
  private async announceResignIn(): Promise<void> {
    if (localStorage.getItem(TOAST_KEY) == null) return;
    localStorage.removeItem(TOAST_KEY);
    // the toast thunk can load after the plugin starts
    for (let i = 0; i < 15 && !this.api.signal.aborted; i++) {
      try {
        await this.api.redux.dispatchThunk('enqueueHuddleToast', {
          content: 'You were signed back in.',
          svgIconProps: { name: 'check-circle' },
          duration: 5000,
        });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }
}
