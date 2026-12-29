// Adapted from Taut's AccountSwitcher (MIT, github.com/jeremy46231/taut).

import { SlickPlugin, type MenuTemplateItem } from '$slick';

import { getActiveTeam, readLocalConfig } from '../../app/slack/localConfig.ts';
import * as meta from './meta.ts';
import { SendAs } from './actAs.tsx';
import { makeManageAccounts, MANAGE_CSS } from './manage.tsx';
import { makeAddTokens, TOKENS_CSS, type ImportResult } from './addTokens.tsx';
import { accountForShortcut, readPrefs, withShortcut, type AccountPrefs } from './prefs.ts';
import { comboFromEvent } from '../../shared/shortcut.ts';
import { AccountAvatar, MENU_CSS, memberName } from './ui.tsx';
import {
  captureCandidate,
  scopedMemberId,
  workspaceSnapshot,
  savedWorkspaces,
  type SavedWorkspace,
  type WorkspaceAccountSummary,
} from './session.ts';
import { addSavedWorkspaceItems } from './workspaceMenu.ts';

type MenuFromTemplateProps = { template?: MenuTemplateItem[] };
type AccountRowProps = {
  userId: string;
  isCurrent: boolean;
  savedLabel?: string;
};

const SIGN_OUT_KEYS = ['sign-out', 'signout-submenu'];
const SIGN_IN_URL = 'https://app.slack.com/ssb/signin';
const SWITCHER_KEY = 'slick-account-switcher';

function WorkspaceIcon({ workspace }: { workspace: SavedWorkspace }) {
  const [failed, setFailed] = React.useState(false);
  return workspace.iconUrl && !failed ? (
    <img
      src={workspace.iconUrl}
      alt=""
      width={36}
      height={36}
      style={{ borderRadius: '4px', objectFit: 'cover' }}
      onError={() => setFailed(true)}
    />
  ) : (
    <span aria-hidden="true">{workspace.name.slice(0, 1).toUpperCase()}</span>
  );
}

export default class AccountSwitcher extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements', 'members', 'redux', 'messages', 'channels', 'modal'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['restore', 'restoreMinutes', 'liveConnection', 'markRead'];

  private accountsStore = new this.api.Store<WorkspaceAccountSummary[]>([]);
  private workspacesStore = new this.api.Store<SavedWorkspace[]>([]);
  private allStore = new this.api.Store<WorkspaceAccountSummary[]>([]);
  private prefsStore = new this.api.Store<AccountPrefs>({});
  private sendAs: SendAs | null = null;
  private manageModal: { close: () => void } | null = null;
  private addModal: { close: () => void } | null = null;
  private tokensModal: { close: () => void } | null = null;
  private currentUserId: string | null = null;
  private currentTeamId: string | null = null;
  private currentEnterpriseId: string | null = null;
  private sessionRevision = 0;
  private wakeCapture: (() => void) | undefined;
  private SvgIcon = this.api.elements.SvgIcon;
  private AccountRow: React.FC<AccountRowProps> = () => null;

  start() {
    this.api.main.on('session-changed', () => {
      this.sessionRevision++;
      this.wakeCapture?.();
    });
    this.AccountRow = this.makeAccountRow();
    this.api.setStyle(MENU_CSS + MANAGE_CSS + ADD_CSS + TOKENS_CSS, 'manage');
    this.installShortcuts();
    void this.api.storage.get('prefs', {}).then((value) => {
      if (!this.api.signal.aborted) this.prefsStore.set(readPrefs(value));
    });
    if (this.api.loader === 'electron' && this.config.sendAs) {
      this.sendAs = new SendAs({
        api: this.api,
        config: () => this.config,
        accounts: () => this.accountsStore.get(),
        useAccounts: () => this.accountsStore.use(),
        memberId: (account) => this.memberId(account),
        currentUserId: () => {
          this.syncScope();
          return this.currentUserId;
        },
        teamId: () => {
          this.syncScope();
          return this.currentTeamId;
        },
        prefs: () => this.prefsStore.get(),
        log: (...args) => this.log(...args),
        openManage: () => this.openManage(),
      });
      this.sendAs.install();
      this.prefsStore.subscribe(() => this.sendAs?.applyColor());
    }

    this.api.patchComponent<MenuFromTemplateProps>('MenuFromTemplate', (Original) => (props) => {
      const accounts = this.accountsStore.use();
      const template = props.template;
      if (Array.isArray(template)) {
        const index = template.findIndex((item) => item && SIGN_OUT_KEYS.includes(item.key));
        const already = template.some((item) => item?.key === SWITCHER_KEY);
        if (index !== -1 && !already) {
          const next = [...template.slice(0, index), this.buildSwitcherItem(accounts), ...template.slice(index)];
          return <Original {...props} template={next} />;
        }
      }
      return <Original {...props} />;
    });

    if (this.api.loader !== 'extension') {
      this.api.patchComponent<{ menuClassNames?: string; children?: React.ReactNode }>(
        'Menu',
        (Original) => (props) => {
          const workspaces = this.workspacesStore.use();
          if (!props.menuClassNames?.split(' ').includes('p-team_switcher_menu') || !Array.isArray(props.children))
            return <Original {...props} />;
          const children = props.children as React.ReactElement<{
            onSelected?: () => void;
            children?: React.ReactNode;
          }>[];
          const next = addSavedWorkspaceItems(children, workspaces, (source, workspace) =>
            React.cloneElement(source, {
              key: `slick-saved-workspace__${workspace.teamId}`,
              onSelected: () => void this.switchTo(workspace.accountId, workspace.teamId),
              children: (
                <div className="p-add_team_label" data-slick-saved-workspace={workspace.teamId}>
                  <div className="p-add_team_label__icon" aria-hidden="true">
                    <WorkspaceIcon key={workspace.iconUrl ?? workspace.teamId} workspace={workspace} />
                  </div>
                  <div>
                    <div>{workspace.name}</div>
                    <div style={{ fontSize: '12px', opacity: 0.7 }}>
                      {workspace.domain ? `${workspace.domain}.slack.com` : 'Saved workspace'}
                    </div>
                  </div>
                </div>
              ),
            }),
          );
          return <Original {...props} children={next} />;
        },
      );
    }

    void (this.api.loader === 'extension' ? this.refreshBrowserAccounts() : this.captureAndRefresh());
  }

  stop() {
    this.sendAs?.stop();
    this.sendAs = null;
    this.manageModal?.close();
    this.manageModal = null;
    this.addModal?.close();
    this.addModal = null;
    this.tokensModal?.close();
    this.tokensModal = null;
  }

  onSettingsChange() {
    this.sendAs?.onSettingsChange();
  }

  private setShortcut(accountId: string, shortcut: string | null) {
    this.savePrefs(withShortcut(this.prefsStore.get(), accountId, shortcut));
  }

  private savePrefs(next: AccountPrefs) {
    this.prefsStore.set(next);
    void this.api.storage.set('prefs', next);
  }

  // With send-as on, a shortcut picks who you send as; otherwise it switches to that account.
  private installShortcuts() {
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.repeat || !(event.target instanceof Element)) return;
        if (event.target.closest('[data-slick-shortcut-recorder]')) return;
        const combo = comboFromEvent(event);
        const accountId = combo && accountForShortcut(this.prefsStore.get(), combo);
        const pool = this.sendAs ? this.accountsStore.get() : this.allStore.get();
        const account = accountId && pool.find((entry) => entry.userId === accountId);
        if (!account) return;
        event.preventDefault();
        event.stopPropagation();
        const current = this.memberId(account) === this.currentUserId;
        if (this.sendAs) this.sendAs.switchByKey(current ? null : account.userId);
        else if (!current) void this.switchTo(account.userId);
      },
      { capture: true, signal: this.api.signal },
    );
  }

  private setColor(accountId: string, color: string) {
    const prefs = this.prefsStore.get();
    this.savePrefs({ ...prefs, [accountId]: { ...prefs[accountId], color } });
  }

  private openManage() {
    if (this.api.loader === 'extension') {
      void this.api.main.call('open').catch((error: unknown) => this.log('Could not open accounts', error));
      return;
    }
    this.manageModal?.close();
    void this.refresh();
    const Manage = makeManageAccounts({
      api: this.api,
      all: this.allStore,
      prefs: this.prefsStore,
      setColor: (accountId, color) => this.setColor(accountId, color),
      setShortcut: (accountId, shortcut) => this.setShortcut(accountId, shortcut),
      memberId: (account) => this.memberId(account),
      currentUserId: () => this.currentUserId,
      sendAs: this.sendAs,
      switchTo: (accountId) => this.switchTo(accountId),
      remove: (accountId) => this.removeAccount(accountId),
      add: () => this.addAccount(),
      close: () => this.manageModal?.close(),
    });
    this.manageModal = this.api.modal.openModal({
      title: 'Manage accounts',
      body: <Manage />,
      submitText: 'Done',
      showCancelButton: false,
      onClose: () => {
        this.manageModal = null;
      },
    });
  }

  private async refreshBrowserAccounts() {
    // Only summaries cross the page bridge. Saving and switching sessions require
    // a click in the extension's account manager, never a forgeable page request.
    while (!this.api.signal.aborted) {
      this.updateCurrentScope();
      await this.refresh();
      await this.delay(2_000);
    }
  }

  private async captureAndRefresh() {
    let captured = '';
    await this.refresh();
    // Redirect logins can update the running client after plugin startup.
    // Keep retrying until localConfig catches up, but do not recapture unchanged sessions.
    while (!this.api.signal.aborted) {
      let retryDelay = 2_000;
      try {
        const { localConfig, teamId } = this.activeTeam();
        const liveUserId = this.api.members.getCurrentMemberId();
        const team = captureCandidate(localConfig, teamId, liveUserId);
        if (this.updateCurrentScope()) await this.refresh();
        const snapshot = workspaceSnapshot(localConfig);
        const signature = team ? JSON.stringify([this.sessionRevision, teamId, team, snapshot]) : '';
        if (signature && signature !== captured) {
          const current = await this.api.main.call<WorkspaceAccountSummary>('capture', teamId, team, snapshot);
          if (current && !this.api.signal.aborted) {
            captured = signature;
            this.updateCurrentScope();
            await this.refresh();
          }
        }
      } catch (error) {
        this.log('Account capture failed', error);
        retryDelay = 10_000;
      }
      await this.delay(retryDelay);
    }
  }

  private delay(ms: number): Promise<void> {
    if (this.api.signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.api.signal.removeEventListener('abort', finish);
        if (this.wakeCapture === finish) this.wakeCapture = undefined;
        resolve();
      };
      const timer = setTimeout(finish, ms);
      this.wakeCapture = finish;
      this.api.signal.addEventListener('abort', finish, { once: true });
    });
  }

  private activeTeam() {
    const localConfig = readLocalConfig();
    const route = /^\/client\/([^/]+)/.exec(location.pathname)?.[1];
    let teamId = localConfig.lastActiveTeamId;
    if (route) {
      try {
        teamId = decodeURIComponent(route);
      } catch {
        teamId = route;
      }
    }
    return { localConfig, teamId, team: getActiveTeam(localConfig) };
  }

  // The capture loop only polls, so a workspace switch would otherwise leave send-as on the old team.
  private syncScope() {
    const route = /^\/client\/([^/]+)/.exec(location.pathname)?.[1];
    if (route && route !== this.currentTeamId && this.updateCurrentScope()) void this.refresh();
  }

  private updateCurrentScope(): boolean {
    const { teamId, team } = this.activeTeam();
    const userId = this.api.members.getCurrentMemberId() ?? null;
    const enterpriseId =
      typeof team?.enterprise_id === 'string' ? team.enterprise_id : teamId?.startsWith('E') ? teamId : null;
    const changed =
      userId !== this.currentUserId ||
      (teamId ?? null) !== this.currentTeamId ||
      enterpriseId !== this.currentEnterpriseId;
    this.currentUserId = userId;
    this.currentTeamId = teamId ?? null;
    this.currentEnterpriseId = enterpriseId;
    return changed;
  }

  private memberId(account: WorkspaceAccountSummary) {
    return scopedMemberId(account, this.currentTeamId, this.currentEnterpriseId);
  }

  private async captureCurrent(): Promise<WorkspaceAccountSummary | null> {
    const { localConfig, teamId } = this.activeTeam();
    const team = captureCandidate(localConfig, teamId, this.api.members.getCurrentMemberId());
    if (!teamId || !team) return null;
    return this.api.main.call<WorkspaceAccountSummary>('capture', teamId, team, workspaceSnapshot(localConfig));
  }

  private async refresh() {
    try {
      const all = await this.api.main.call<WorkspaceAccountSummary[]>('list');
      this.workspacesStore.set(savedWorkspaces(all));
      this.allStore.set(all.toSorted((a, b) => b.updatedAt - a.updatedAt));
      const scoped = all.filter((account) => this.memberId(account));
      const sorted = scoped.toSorted((a, b) => {
        const currentOrder =
          Number(this.memberId(b) === this.currentUserId) - Number(this.memberId(a) === this.currentUserId);
        return currentOrder || b.updatedAt - a.updatedAt;
      });
      this.accountsStore.set(sorted);
      this.sendAs?.revalidate();
    } catch (error) {
      this.log('Failed to refresh accounts', error);
    }
  }

  private async removeAccount(userId: string) {
    try {
      await this.api.main.call('forget', userId);
    } catch (error) {
      this.log('Failed to remove account', error);
    }
    await this.refresh();
  }

  private async switchTo(userId: string, teamId?: string) {
    try {
      if (this.api.loader === 'extension') {
        await this.api.main.call('open', userId);
        return;
      }
      try {
        await this.captureCurrent();
      } catch (error) {
        throw new Error(
          `Saving the current account failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
          { cause: error },
        );
      }
      await this.api.main.call('switchTo', userId, teamId ?? this.activeTeam().teamId).catch((error: unknown) => {
        throw new Error(
          `Verifying or restoring the target account failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
          { cause: error },
        );
      });
    } catch (error) {
      this.log('Switch failed', error);
      window.alert(`Could not switch accounts.\n\n${error instanceof Error ? error.message : 'Please try again.'}`);
    }
  }

  private async addAccount() {
    try {
      if (this.api.loader === 'extension') {
        await this.api.main.call('open');
        return;
      }
      await this.captureCurrent();
      this.openAddDialog();
    } catch (error) {
      this.log('Add account failed', error);
    }
  }

  private openTokensDialog() {
    this.manageModal?.close();
    this.addModal?.close();
    this.tokensModal?.close();
    const AddTokens = makeAddTokens({
      api: this.api,
      importTokens: async (pairs) => {
        const results = await this.api.main.call<ImportResult[]>('importTokens', pairs);
        await this.refresh();
        return results;
      },
    });
    this.tokensModal = this.api.modal.openModal({
      title: 'Add accounts with tokens',
      body: <AddTokens />,
      showSubmitButton: false,
      cancelText: 'Done',
      onClose: () => {
        this.tokensModal = null;
      },
      onCancel: () => {
        this.tokensModal = null;
      },
    });
  }

  // Your account stays signed in until the browser hands back a sign-in link; the switch happens then.
  private openAddDialog() {
    this.manageModal?.close();
    this.addModal?.close();
    const userId = this.currentUserId;
    const { members } = this.api;
    const { Button } = this.api.elements;
    const Body = () => {
      const member = members.useMember(userId ?? '');
      const name = memberName(member);
      const [started, setStarted] = React.useState(false);
      const [copied, setCopied] = React.useState(false);
      const openBrowser = () => {
        setStarted(true);
        void this.api.main.call('addAccount').catch((error) => this.log('Add account failed', error));
      };
      const useTokens = () => this.openTokensDialog();
      const copy = () =>
        void navigator.clipboard.writeText(SIGN_IN_URL).then(
          () => {
            setCopied(true);
            setStarted(true);
          },
          (error: unknown) => this.log('Could not copy the sign-in link', error),
        );
      const saved = name ? (
        <>
          , and{' '}
          <span className="slick-add__who">
            <AccountAvatar url={member?.profile?.image_48} size={20} />
            {name}
          </span>{' '}
          stays saved.
        </>
      ) : (
        '.'
      );
      const text = !started
        ? 'Sign in to the other account in your browser. Slack switches to it'
        : `${copied ? 'Paste the link into any browser and sign in there' : 'Finish signing in in your browser'}. Slack switches to the new account`;
      return (
        <div className="slick-add">
          {started && (
            <div className="slick-add__wait" role="status">
              <span className="slick-add__spinner" aria-hidden="true" />
              Waiting for you to sign in…
            </div>
          )}
          <p className="slick-add__text">
            {text} when you're done{saved}
          </p>
          {started ? (
            <div className="slick-add__links">
              <button type="button" className="c-link--button" onClick={openBrowser}>
                {copied ? 'Open browser' : 'Open browser again'}
              </button>
              <button type="button" className="c-link--button" onClick={copy}>
                {copied ? 'Copied' : 'Copy link'}
              </button>
              <button type="button" className="c-link--button" onClick={useTokens}>
                Use tokens instead
              </button>
            </div>
          ) : (
            <div className="slick-add__actions">
              <Button type="primary" size="medium" onClick={openBrowser}>
                Open browser
              </Button>
              <Button type="outline" size="medium" onClick={copy}>
                Copy link
              </Button>
              <Button type="outline" size="medium" onClick={useTokens}>
                Use tokens
              </Button>
            </div>
          )}
        </div>
      );
    };
    this.addModal = this.api.modal.openModal({
      title: 'Add an account',
      body: <Body />,
      showSubmitButton: false,
      cancelText: 'Cancel',
      onClose: () => {
        this.addModal = null;
      },
      onCancel: () => {
        this.addModal = null;
      },
    });
  }

  private makeAccountRow(): React.FC<AccountRowProps> {
    const { members } = this.api;
    const SvgIcon = this.SvgIcon;

    return function AccountRow({ userId, isCurrent, savedLabel }) {
      const member = members.useMember(userId);
      const profile = member?.profile;
      const name = profile?.display_name || profile?.real_name || member?.real_name || savedLabel;
      const avatar = profile?.image_48;

      return (
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flex: '1 1 auto',
            minWidth: 0,
            position: 'relative',
            top: '1px',
          }}
        >
          <span
            style={{
              width: '20px',
              height: '20px',
              flex: '0 0 auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isCurrent && <SvgIcon name="check-filled" size={16} inline />}
          </span>
          {avatar ? (
            <img src={avatar} alt="" width={20} height={20} style={{ borderRadius: '4px', flex: '0 0 auto' }} />
          ) : (
            <span
              style={{
                width: '20px',
                height: '20px',
                borderRadius: '4px',
                flex: '0 0 auto',
                background: 'rgba(var(--sk_foreground_low_solid, 221, 221, 221), 0.1)',
              }}
            />
          )}
          {name ? (
            <span
              style={{
                flex: '1 1 auto',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {name}
            </span>
          ) : (
            <span
              style={{
                flex: '0 1 90px',
                height: '12px',
                borderRadius: '4px',
                background: 'rgba(var(--sk_foreground_low_solid, 221, 221, 221), 0.1)',
              }}
            />
          )}
        </span>
      );
    };
  }

  private buildSwitcherItem(accounts: WorkspaceAccountSummary[]): MenuTemplateItem {
    const AccountRow = this.AccountRow;
    const template: MenuTemplateItem[] = accounts
      .filter((account) => this.memberId(account))
      .map((account) => {
        const userId = this.memberId(account)!;
        const isCurrent = userId === this.currentUserId;
        return {
          key: `slick-account-switcher__${account.userId}`,
          label: <AccountRow userId={userId} isCurrent={isCurrent} savedLabel={account.label} />,
          click: isCurrent ? undefined : () => void this.switchTo(account.userId),
        };
      });

    if (template.length) template.push({ key: 'slick-account-switcher__separator', type: 'separator' });
    template.push({
      key: 'slick-account-switcher__add',
      label: 'Add another account',
      click: () => void this.addAccount(),
    });
    template.push({
      key: 'slick-account-switcher__manage',
      label: 'Manage accounts…',
      click: () => this.openManage(),
    });

    return { key: SWITCHER_KEY, label: 'Switch account', type: 'submenu', template };
  }
}

const ADD_CSS = `
.slick-add { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
.slick-add__wait { display: flex; align-items: center; gap: 10px; color: var(--dt_color-content-sec, inherit); font-size: 13px; }
.slick-add__spinner {
  width: 14px; height: 14px; border-radius: 50%; flex: none;
  border: 2px solid var(--dt_color-otl-pry, rgba(127, 127, 127, 0.3));
  border-top-color: var(--dt_color-content-pry, currentColor);
  animation: slick-add-spin 0.9s linear infinite;
}
@keyframes slick-add-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .slick-add__spinner { animation-duration: 3s; } }
.slick-add__text { margin: 0; line-height: 1.47; }
.slick-add__who { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; vertical-align: bottom; }
.slick-add__links { display: flex; gap: 16px; font-size: 15px; }
.slick-add__actions { display: flex; gap: 8px; }
`;
