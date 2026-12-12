import type { SlickAPI } from '$slick';
import type { Store } from '../../app/store.ts';
import type { SendAs } from './actAs.tsx';
import { ACCOUNT_COLORS, accountColor, type AccountPrefs } from './prefs.ts';
import { CYCLE_COMBOS, comboFromEvent, formatCombo } from './shortcut.ts';
import { isMac, Popover } from './ui.tsx';
import type { WorkspaceAccountSummary } from './session.ts';

export type ManageHost = {
  api: SlickAPI;
  /** Every saved account, newest first. */
  all: Store<WorkspaceAccountSummary[]>;
  prefs: Store<AccountPrefs>;
  setColor: (accountId: string, color: string) => void;
  setShortcut: (accountId: string, shortcut: string | null) => void;
  memberId: (account: WorkspaceAccountSummary) => string | undefined;
  currentUserId: () => string | null;
  sendAs: SendAs | null;
  canRemove: boolean;
  switchTo: (accountId: string) => Promise<void>;
  remove: (accountId: string) => Promise<void>;
  add: () => Promise<void>;
  close: () => void;
};

type Check = { state: 'checking' } | { state: 'ok' } | { state: 'error'; message: string };

export function makeManageAccounts(host: ManageHost) {
  const { members } = host.api;
  const { Tooltip } = host.api.elements;

  function ShortcutField({
    accountId,
    title,
    recording,
    setRecording,
  }: {
    accountId: string;
    title: string;
    recording: boolean;
    setRecording: (recording: boolean) => void;
  }) {
    const prefs = host.prefs.use();
    const shortcut = prefs[accountId]?.shortcut;
    const [hint, setHint] = React.useState<string | null>(null);
    const ref = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
      if (recording) ref.current?.focus();
    }, [recording]);
    const stop = () => {
      setRecording(false);
      setHint(null);
    };
    if (!shortcut && !recording) return null;
    return (
      <Tooltip tip={hint ?? (recording ? 'Esc cancels · Backspace clears' : title)} position="top">
        <button
          ref={ref}
          type="button"
          data-slick-shortcut-recorder=""
          className="slick-manage-shortcut"
          data-recording={recording}
          aria-label={recording ? 'Press a shortcut' : `Shortcut ${formatCombo(shortcut!, isMac())}. Press to change`}
          onClick={() => setRecording(true)}
          onBlur={stop}
          onKeyDown={(event) => {
            if (!recording) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Escape') return stop();
            if (event.key === 'Backspace' || event.key === 'Delete') {
              host.setShortcut(accountId, null);
              return stop();
            }
            const combo = comboFromEvent(event.nativeEvent);
            if (!combo) {
              if (!['Control', 'Alt', 'Shift', 'Meta'].includes(event.key))
                setHint(`Hold ${isMac() ? '⌃, ⌥ or ⌘' : 'Ctrl, Alt or Win'} with a key`);
              return;
            }
            if (CYCLE_COMBOS.has(combo)) return setHint(`${formatCombo(combo, isMac())} already cycles accounts`);
            host.setShortcut(accountId, combo);
            stop();
          }}
        >
          {recording ? 'Press keys…' : <kbd>{formatCombo(shortcut!, isMac())}</kbd>}
        </button>
      </Tooltip>
    );
  }

  function IconButton({
    label,
    onClick,
    children,
    active = false,
    disabled = false,
  }: {
    label: string;
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
    children: React.ReactNode;
    active?: boolean;
    disabled?: boolean;
  }) {
    return (
      <Tooltip tip={label} position="top">
        <button
          type="button"
          className="slick-manage-icon"
          aria-label={label}
          aria-pressed={active || undefined}
          data-active={active}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </button>
      </Tooltip>
    );
  }

  function AccountCard({ account, check }: { account: WorkspaceAccountSummary; check?: Check }) {
    const prefs = host.prefs.use();
    const acting = host.sendAs?.acting.use() ?? null;
    const memberId = host.memberId(account);
    const member = members.useMember(memberId ?? '');
    const [confirming, setConfirming] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [menu, setMenu] = React.useState<{ x: number; y: number } | null>(null);
    const [recording, setRecording] = React.useState(false);
    const current = !!memberId && memberId === host.currentUserId();
    const alts = host.sendAs?.altList() ?? [];
    const isAlt = alts.some((alt) => alt.accountId === account.userId);
    const workspaces = Object.entries(account.workspaces ?? {}).filter(
      ([, team]) => !team.enterpriseId || !account.workspaces?.[team.enterpriseId],
    );
    const firstIcon = workspaces.find(([, team]) => team.iconUrl)?.[1].iconUrl;
    const name = member?.profile?.display_name || member?.real_name || account.label?.split(' · ')[0] || account.userId;
    const realName = member?.profile?.real_name && member.profile.real_name !== name ? member.profile.real_name : null;
    const color = isAlt ? accountColor(prefs, account.userId, alts) : undefined;
    const sending = acting === account.userId;
    const where = workspaces.length
      ? workspaces.map(([id, team]) => team.name || team.domain || id).join(', ')
      : account.label;
    const status =
      check?.state === 'checking'
        ? 'Checking…'
        : check?.state === 'ok'
          ? 'Session active'
          : check?.state === 'error'
            ? check.message
            : null;
    const canShortcut = isAlt || current || !host.sendAs;
    const shortcut = prefs[account.userId]?.shortcut;
    const shortcutTitle = host.sendAs
      ? current
        ? 'Switch back to sending as yourself'
        : 'Send as this account'
      : 'Switch to this account';

    if (confirming)
      return (
        <li className="slick-manage-card slick-manage-card--confirm">
          <span className="slick-manage-confirm__text">
            Remove <strong>{name}</strong> from Slick? You can add it again later.
          </span>
          <button
            type="button"
            className="c-button c-button--outline c-button--small"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="c-button c-button--danger c-button--small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await host.remove(account.userId);
              setBusy(false);
              setConfirming(false);
            }}
          >
            Remove
          </button>
        </li>
      );

    return (
      <li className="slick-manage-card" data-current={current} data-sending={sending}>
        <span className="slick-manage-card__avatar">
          {member?.profile?.image_72 || firstIcon ? (
            <img src={member?.profile?.image_72 ?? firstIcon} alt="" width={40} height={40} />
          ) : (
            <span>{name.slice(0, 1).toUpperCase()}</span>
          )}
          {color && <span className="slick-manage-card__dot" style={{ background: color }} />}
        </span>
        <span className="slick-manage-card__body">
          <span className="slick-manage-card__title">
            <span className="slick-manage-card__name">{name}</span>
            {realName && <span className="slick-manage-card__real">{realName}</span>}
            {current && <span className="slick-manage-badge">You</span>}
          </span>
          <span className="slick-manage-card__meta">
            {where}
            {status && (
              <span className={`slick-manage-card__status slick-manage-card__status--${check?.state}`}>{status}</span>
            )}
          </span>
        </span>
        <span className="slick-manage-card__actions">
          {canShortcut && (shortcut || recording) && (
            <span className="slick-manage-slot--key">
              <ShortcutField
                accountId={account.userId}
                title={shortcutTitle}
                recording={recording}
                setRecording={setRecording}
              />
            </span>
          )}
          {host.sendAs && isAlt && (
            <span className="slick-manage-slot--send">
              <IconButton
                label={sending ? 'Stop sending as this account' : 'Send as this account'}
                active={sending}
                onClick={() => host.sendAs?.setActing(sending ? null : account.userId)}
              >
                <SendIcon />
              </IconButton>
            </span>
          )}
          {!current && (
            <span className="slick-manage-slot--switch">
              <IconButton
                label="Switch to this account"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  host.close();
                  await host.switchTo(account.userId);
                }}
              >
                <SwitchIcon />
              </IconButton>
            </span>
          )}
          {(canShortcut || isAlt || (!current && host.canRemove)) && (
            <span className="slick-manage-slot--more">
              <IconButton
                label="More"
                active={!!menu}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  setMenu(menu ? null : { x: box.right, y: box.bottom + 4 });
                }}
              >
                <MoreIcon />
              </IconButton>
            </span>
          )}
        </span>
        {menu && (
          <Popover at={menu} alignEnd onClose={() => setMenu(null)} label={`${name} options`}>
            {isAlt && (
              <>
                <div className="slick-actas-heading">Colour</div>
                <div className="slick-manage-swatches" role="radiogroup" aria-label="Colour">
                  {ACCOUNT_COLORS.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      role="radio"
                      aria-checked={swatch === color}
                      aria-label={`Use ${swatch}`}
                      className="slick-manage-swatch"
                      style={{ background: swatch }}
                      onClick={() => host.setColor(account.userId, swatch)}
                    />
                  ))}
                </div>
                {(canShortcut || (!current && host.canRemove)) && (
                  <div className="slick-actas-separator" role="separator" />
                )}
              </>
            )}
            {canShortcut && (
              <button
                type="button"
                role="menuitem"
                className="slick-actas-row slick-actas-row--plain"
                onClick={() => {
                  setMenu(null);
                  setRecording(true);
                }}
              >
                <span className="slick-actas-row__name">{shortcut ? 'Change shortcut…' : 'Add shortcut…'}</span>
              </button>
            )}
            {canShortcut && shortcut && (
              <button
                type="button"
                role="menuitem"
                className="slick-actas-row slick-actas-row--plain"
                onClick={() => {
                  host.setShortcut(account.userId, null);
                  setMenu(null);
                }}
              >
                <span className="slick-actas-row__name">Remove shortcut</span>
              </button>
            )}
            {!current && host.canRemove && (
              <>
                {canShortcut && <div className="slick-actas-separator" role="separator" />}
                <button
                  type="button"
                  role="menuitem"
                  className="slick-actas-row slick-actas-row--plain slick-manage-danger"
                  onClick={() => {
                    setMenu(null);
                    setConfirming(true);
                  }}
                >
                  <span className="slick-actas-row__name">Remove account…</span>
                </button>
              </>
            )}
          </Popover>
        )}
      </li>
    );
  }

  return function ManageAccounts() {
    const all = host.all.use();
    const [checks, setChecks] = React.useState<Record<string, Check>>({});
    const verifyAll = React.useCallback(async () => {
      const accounts = host.all.get();
      setChecks(Object.fromEntries(accounts.map((account) => [account.userId, { state: 'checking' } as Check])));
      await Promise.all(
        accounts.map(async (account) => {
          let check: Check;
          try {
            const result = await host.api.main.call<{ ok: boolean; error?: string }>('verify', account.userId);
            check = result.ok ? { state: 'ok' } : { state: 'error', message: result.error ?? 'Session expired' };
          } catch (error) {
            check = { state: 'error', message: error instanceof Error ? error.message : 'Could not check' };
          }
          setChecks((previous) => ({ ...previous, [account.userId]: check }));
        }),
      );
    }, []);

    const sorted = all.toSorted((a, b) => {
      const current = host.currentUserId();
      return Number(host.memberId(b) === current) - Number(host.memberId(a) === current) || b.updatedAt - a.updatedAt;
    });

    return (
      <div className="slick-manage">
        <p className="slick-manage__intro">
          {host.sendAs
            ? 'Send as an account to post as it from here, or switch this window to it.'
            : 'Switch this window to any account saved on this computer.'}
        </p>
        {sorted.length ? (
          <ul className="slick-manage__list">
            {sorted.map((account) => (
              <AccountCard key={account.userId} account={account} check={checks[account.userId]} />
            ))}
          </ul>
        ) : (
          <p className="slick-manage__empty">No saved accounts yet. Add one to get started.</p>
        )}
        <div className="slick-manage__footer">
          <button
            type="button"
            className="c-button c-button--primary c-button--medium"
            onClick={() => {
              host.close();
              void host.add();
            }}
          >
            Add another account
          </button>
          {sorted.length > 0 && (
            <button
              type="button"
              className="c-button c-button--outline c-button--medium"
              onClick={() => void verifyAll()}
            >
              Check sessions
            </button>
          )}
        </div>
      </div>
    );
  };
}

const icon = (d: string) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <path fill="currentColor" d={d} />
  </svg>
);
const SendIcon = () =>
  icon(
    'M2.6 3.2a.75.75 0 0 1 .82-.1l14 6.25a.75.75 0 0 1 0 1.37l-14 6.25a.75.75 0 0 1-1.03-.88L4.2 10 2.4 4.1a.75.75 0 0 1 .2-.9M5.55 10.75l-1.2 4.06L14.9 10 4.35 5.2l1.2 4.05H10a.75.75 0 0 1 0 1.5z',
  );
const SwitchIcon = () =>
  icon(
    'M13.47 2.47a.75.75 0 0 1 1.06 0l3 3a.75.75 0 0 1 0 1.06l-3 3a.75.75 0 1 1-1.06-1.06l1.72-1.72H4a.75.75 0 0 1 0-1.5h11.19l-1.72-1.72a.75.75 0 0 1 0-1.06m-6.94 8a.75.75 0 0 1 0 1.06l-1.72 1.72H16a.75.75 0 0 1 0 1.5H4.81l1.72 1.72a.75.75 0 1 1-1.06 1.06l-3-3a.75.75 0 0 1 0-1.06l3-3a.75.75 0 0 1 1.06 0',
  );
const MoreIcon = () =>
  icon(
    'M4.5 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m7 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m5.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3',
  );
export const MANAGE_CSS = `
.slick-manage { display: flex; flex-direction: column; gap: 16px; }
.slick-manage__intro { margin: 0; color: var(--dt_color-content-sec, inherit); font-size: 14px; line-height: 1.45; }
.slick-manage__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.slick-manage__empty { margin: 0; opacity: .7; }
.slick-manage-card {
  display: flex; align-items: center; gap: 12px; min-height: 64px;
  padding: 10px 12px 10px 14px; border-radius: 10px;
  border: 1px solid var(--dt_color-otl-ter, #fff2); background: var(--dt_color-surf-pry, transparent);
}
.slick-manage-card[data-sending="true"] { border-color: var(--slick-actas-color, var(--dt_color-content-hgl-1)); }
.slick-manage-card__avatar {
  position: relative; flex: 0 0 auto; width: 40px; height: 40px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 18px;
  background: var(--dt_color-surf-sec, #fff1);
}
.slick-manage-card__avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 8px; }
.slick-manage-card__dot {
  position: absolute; right: -3px; bottom: -3px; width: 12px; height: 12px; border-radius: 50%;
  box-shadow: 0 0 0 2px var(--dt_color-surf-pry, #222529);
}
.slick-manage-card__body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.slick-manage-card__title { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.slick-manage-card__name { font-weight: 700; font-size: 15px; white-space: nowrap; }
.slick-manage-card__real {
  font-size: 13px; color: var(--dt_color-content-sec, inherit); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.slick-manage-card__meta {
  display: flex; gap: 8px; font-size: 13px; color: var(--dt_color-content-sec, inherit);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.slick-manage-card__status::before { content: '·'; margin-right: 8px; color: var(--dt_color-content-sec, inherit); }
.slick-manage-card__status--ok { color: #2bac76; }
.slick-manage-card__status--error { color: var(--dt_color-content-imp, #e01e5a); }
.slick-manage-card__actions {
  display: grid; grid-template-columns: auto repeat(3, 32px); align-items: center; gap: 4px; flex: 0 0 auto;
}
.slick-manage-slot--key { grid-column: 1; }
.slick-manage-slot--send { grid-column: 2; }
.slick-manage-slot--switch { grid-column: 3; }
.slick-manage-slot--more { grid-column: 4; }
.slick-manage-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0;
  border: 0; border-radius: 6px; background: none; cursor: pointer; color: var(--dt_color-content-sec, inherit);
}
.slick-manage-icon:hover:not(:disabled), .slick-manage-icon[data-active="true"] {
  background: var(--dt_color-surf-ter, #fff1); color: var(--dt_color-content-pry, inherit);
}
.slick-manage-card[data-sending="true"] .slick-manage-icon[aria-pressed="true"] {
  background: var(--slick-actas-color, var(--dt_color-content-hgl-1)); color: #fff;
}
.slick-manage-icon:disabled { opacity: .5; cursor: default; }
.slick-manage-shortcut {
  display: inline-flex; align-items: center; gap: 5px; height: 26px; margin-right: 4px; padding: 0 8px;
  border-radius: 6px; border: 1px solid var(--dt_color-otl-ter, #fff2); background: none; cursor: pointer;
  font: inherit; font-size: 12px; color: var(--dt_color-content-pry, inherit);
}
.slick-manage-shortcut:hover { border-color: var(--dt_color-content-sec, #fff8); color: var(--dt_color-content-pry, inherit); }
.slick-manage-shortcut[data-recording="true"] {
  border-style: solid; border-color: var(--dt_color-content-hgl-1, #1d9bd1);
  box-shadow: 0 0 0 1px var(--dt_color-content-hgl-1, #1d9bd1); color: var(--dt_color-content-sec, inherit);
}
.slick-manage-shortcut kbd { font: inherit; font-weight: 600; letter-spacing: .5px; }
.slick-manage-swatches { display: flex; gap: 10px; padding: 4px 20px 10px; }
.slick-manage-swatch { width: 20px; height: 20px; border-radius: 50%; border: 0; padding: 0; cursor: pointer; }
.slick-manage-swatch[aria-checked="true"] {
  box-shadow: 0 0 0 2px var(--dt_color-base-pry, #1a1d21), 0 0 0 4px var(--dt_color-content-pry, #fff);
}
.slick-manage-danger, .slick-manage-danger .slick-actas-row__name { color: var(--dt_color-content-imp, #e01e5a); }
.slick-manage-card--confirm { gap: 8px; }
.slick-manage-confirm__text { flex: 1 1 auto; font-size: 14px; }
.slick-manage-badge {
  font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: 4px;
  background: var(--dt_color-surf-sec, #fff1); color: var(--dt_color-content-sec, inherit);
}
.slick-manage__footer { display: flex; gap: 8px; }
`;
