import { reactionChips, type Burst } from './reactionChips.ts';
import { useControlTip } from './useControlTip.ts';
export type { Burst } from './reactionChips.ts';
import type { Reaction } from '../media/peer.ts';
import { stickers, type Sticker } from '../media/stickers.ts';
import { isGif } from '../media/giphy.ts';
import { useHuddleUi, useCallState } from './context.ts';
import type { DialogHandle } from './dialogs.ts';
import { Icon } from './icons.tsx';
import { themeEdges } from './themeEdges.ts';
import { sidebarBoundary } from './ThreadPane.tsx';

export type Theme = { id: string; url: string; previewUrl: string; name: string };

export type PickerProps = { view: Window; send: (r: Reaction) => void; close: () => void; gifs: boolean };

function sampleTheme(image: HTMLImageElement) {
  const canvas = image.ownerDocument.createElement('canvas');
  canvas.width = 16;
  canvas.height = 8;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { top, bottom } = themeEdges(context.getImageData(0, 0, canvas.width, canvas.height));
  image.toggleAttribute('data-dark-top', top);
  image.toggleAttribute('data-dark-bottom', bottom);
}

const BACKDROP_FADE_MS = 400;

function Backdrop({ url, onShown }: { url: string; onShown: (url: string) => void }) {
  const [plain, setPlain] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  React.useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => onShown(url), BACKDROP_FADE_MS);
    return () => clearTimeout(timer);
  }, [loaded, url, onShown]);
  return (
    <img
      key={plain ? 'plain' : 'sampled'}
      className="sbh-backdrop-image"
      data-loaded={loaded || undefined}
      alt=""
      crossOrigin={plain ? undefined : 'anonymous'}
      src={url}
      onError={() => setPlain(true)}
      onLoad={({ currentTarget }) => {
        try {
          if (!plain) sampleTheme(currentTarget);
        } catch {
          // Keep the translucent controls if the browser blocks canvas reads.
        }
        setLoaded(true);
      }}
    />
  );
}

export function CallTheme() {
  const { useSettings, useThemes, useThemeId } = useHuddleUi();
  const { roomId } = useCallState();
  const { showThemes } = useSettings();
  const themes = useThemes();
  const id = useThemeId(roomId);
  const background = showThemes && Array.isArray(themes) && themes.find((x) => x.id === id);
  const url = background ? background.url : '';
  // The last background stays underneath until the next one has faded in.
  const [shown, setShown] = React.useState('');
  React.useEffect(() => {
    if (!url) setShown('');
  }, [url]);
  if (!url) return null;
  return [...new Set([shown || url, url])].map((each) => <Backdrop key={each} url={each} onShown={setShown} />);
}

export function CallReactions() {
  const { useSettings, useBursts } = useHuddleUi();
  const { showReactions, showGifs } = useSettings();
  const items = useBursts().filter((item) => item.kind !== 'gif' || showGifs);
  if (!showReactions || !items.length) return null;
  return <ReactionOverlay items={items} />;
}

function ReactionOverlay({ items }: { items: Burst[] }) {
  const { call, document: doc, getReactionScope, renderEmoji, useSettings } = useHuddleUi();
  const { animateReactions } = useSettings();
  const { localUserId } = useCallState();
  const Scope = React.useMemo(getReactionScope, [getReactionScope]);
  const Boundary = sidebarBoundary();
  const emoji = (value: string, size: 'xlarge' | 'medium') => (Scope ? renderEmoji(value, size) : `:${value}:`);
  const overlay = (
    <>
      <div className="sbh-bursts" aria-hidden="true">
        {items.map((item) => (
          <div
            key={item.id}
            className={'sbh-burst' + (animateReactions ? ' sbh-rise' : '')}
            style={{ left: item.position + '%' }}
          >
            {item.kind === 'gif' ? (
              <img alt="" src={item.value} referrerPolicy="no-referrer" />
            ) : (
              <span className="sbh-burst-emoji">{emoji(item.value, 'xlarge')}</span>
            )}
            <span>{item.name.split(' ')[0]}</span>
          </div>
        ))}
      </div>
      <div className="sbh-reaction-chips">
        {reactionChips(items, localUserId)
          .slice(-5)
          .map(({ reaction, label, names, mine }) => (
            <ReactionChip
              key={reaction.value}
              reaction={reaction}
              names={names}
              label={label}
              mine={mine}
              send={call.react}
            >
              {reaction.kind === 'gif' ? (
                <img src={reaction.value} alt="" referrerPolicy="no-referrer" />
              ) : (
                emoji(reaction.value, 'medium')
              )}
            </ReactionChip>
          ))}
      </div>
    </>
  );
  return Scope && doc.defaultView ? (
    <Boundary fallback={null}>
      <Scope view={doc.defaultView}>{overlay}</Scope>
    </Boundary>
  ) : (
    overlay
  );
}

function ReactionChip({
  reaction,
  names,
  mine,
  label,
  send,
  children,
}: {
  reaction: Reaction;
  names: string[];
  mine: boolean;
  label: string;
  send: (reaction: Reaction) => void;
  children: React.ReactNode;
}) {
  const who = names.join(', ');
  const what = reaction.kind === 'gif' ? 'this GIF' : `:${reaction.value}:`;
  return (
    <button
      type="button"
      data-reacted={mine || undefined}
      aria-label={`${who} reacted with ${what}. React again`}
      {...useControlTip(who)}
      onClick={() => send(reaction)}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

export function ToolbarPicker({ mode, id }: { mode: 'reaction' | 'stickers'; id: string }) {
  const { call, document: doc } = useHuddleUi();
  const state = useCallState();
  const selected = state.stickers.get(state.localAttendeeId);
  const panel = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState('');
  const label = mode === 'reaction' ? 'Send a reaction' : 'Stickers';
  const close = React.useCallback(() => panel.current?.hidePopover(), []);
  React.useEffect(() => {
    if (state.status !== 'connected') close();
  }, [state.status, close]);
  React.useLayoutEffect(() => {
    const el = panel.current;
    const view = doc.defaultView;
    const host = el?.closest('.sbh-window, .sbh-dock');
    const bar = host?.querySelector<HTMLElement>('.sbh-controls, .sbh-card-controls');
    if (!open || !el || !view || !bar) return;
    const footer = host?.querySelector('.sbh-footer');
    footer?.setAttribute('data-picker', '');
    const position = () => {
      const anchor =
        bar.querySelector<HTMLElement>(`button[popovertarget="${id}"]`) ??
        bar.querySelector<HTMLElement>('button[aria-label="More options"]') ??
        bar;
      const rect = anchor.getBoundingClientRect();
      const top = bar.getBoundingClientRect().top;
      el.style.bottom = Math.max(6, view.innerHeight - top + 10) + 'px';
      el.style.maxHeight = Math.max(0, top - 16) + 'px';
      el.style.left =
        Math.max(6, Math.min(rect.left + (rect.width - el.offsetWidth) / 2, view.innerWidth - el.offsetWidth - 6)) +
        'px';
    };
    const observer = new view.ResizeObserver(position);
    observer.observe(el);
    observer.observe(bar);
    if (host) observer.observe(host);
    view.addEventListener('resize', position);
    position();
    return () => {
      observer.disconnect();
      view.removeEventListener('resize', position);
      footer?.removeAttribute('data-picker');
    };
  }, [open, doc, id]);
  const choose = (name: Sticker) => {
    try {
      call.toggleSticker(name);
      close();
    } catch {
      setError('Couldn’t change your sticker.');
    }
  };
  return (
    <div
      id={id}
      ref={panel}
      popover="auto"
      role="dialog"
      aria-label={label}
      className={'sbh-toolbar-picker sbh-' + mode}
      onToggle={(e) => {
        setError('');
        setOpen(e.currentTarget.matches(':popover-open'));
      }}
    >
      {open &&
        (mode === 'reaction' ? (
          <ReactionPicker close={close} setError={setError} />
        ) : (
          <>
            <div className="sbh-sticker-info">
              Select a sticker again to remove it.
              <button type="button" className="sbh-icon-button" onClick={close} aria-label="Close">
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="sbh-sticker-grid">
              {(Object.keys(stickers) as Sticker[]).map((name) => (
                <button type="button" key={name} aria-pressed={selected === name} onClick={() => choose(name)}>
                  <span aria-hidden="true">{stickers[name].emoji}</span>
                  {stickers[name].label}
                </button>
              ))}
            </div>
          </>
        ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function ReactionPicker({ close, setError }: { close: () => void; setError: (error: string) => void }) {
  const { call, document: doc, getPicker, useSettings } = useHuddleUi();
  const { showGifs } = useSettings();
  const Picker = React.useMemo(getPicker, [getPicker]);
  const Boundary = sidebarBoundary();
  const shift = React.useRef(false);
  const remember = (e: React.MouseEvent | React.KeyboardEvent) => {
    shift.current = e.shiftKey;
  };
  const finish = () => {
    if (!shift.current) close();
  };
  const send = (reaction: Reaction) => {
    if (reaction.kind === 'gif' && (!showGifs || !isGif(reaction.value)))
      return setError('Only GIFs from GIPHY are supported.');
    try {
      call.react(reaction);
      setError('');
      finish();
    } catch {
      setError('Couldn’t send this reaction.');
    }
  };
  const quick = (
    <div className="sbh-quick">
      {Object.entries({
        '+1': '👍',
        heart: '❤️',
        clap: '👏',
        joy: '😂',
        tada: '🎉',
        wave: '👋',
        eyes: '👀',
        rocket: '🚀',
      }).map(([value, emoji]) => (
        <button key={value} type="button" aria-label={value} onClick={() => send({ kind: 'emoji', value })}>
          {emoji}
        </button>
      ))}
    </div>
  );

  return (
    <div onClickCapture={remember} onMouseDownCapture={remember} onKeyDownCapture={remember}>
      <Boundary fallback={quick}>
        {Picker && doc.defaultView ? (
          <Picker view={doc.defaultView} gifs={showGifs} send={send} close={finish} />
        ) : (
          quick
        )}
      </Boundary>
    </div>
  );
}

export function ThemeDialog({ handle }: { handle: React.Ref<DialogHandle> }) {
  const { useSettings, useThemes, useThemeId, chooseTheme, loadThemes, setSetting } = useHuddleUi();
  const { roomId } = useCallState();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const { showThemes } = useSettings();
  const themes = useThemes();
  const themeId = useThemeId(roomId);
  const close = () => dialog.current?.close();
  React.useImperativeHandle(handle, () => ({
    open: () => {
      setError('');
      setOpen(true);
      dialog.current?.setAttribute('closedby', 'any');
      dialog.current?.showModal();
      void loadThemes(roomId).catch(() => setError('Couldn’t load themes.'));
    },
  }));
  React.useEffect(() => {
    if (!roomId) close();
  }, [roomId]);
  const choose = async (id: string) => {
    setBusy(true);
    try {
      await chooseTheme(roomId, id);
      close();
    } catch {
      setError('Couldn’t change the theme.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="sbh-topic sbh-appearance sbh-theme"
      aria-label="Choose a theme"
      onClose={() => setOpen(false)}
    >
      {open && (
        <>
          <header className="sbh-sidebar-header">
            <h2>Choose a theme</h2>
            <button type="button" className="sbh-icon-button" onClick={close} aria-label="Close">
              <Icon name="x" size={18} />
            </button>
          </header>
          {error && <p role="alert">{error}</p>}
          <label className="sbh-settings-toggle">
            <input
              type="checkbox"
              checked={showThemes}
              onChange={(e) => void setSetting('showThemes', e.currentTarget.checked)}
            />
            Show themes for me
          </label>
          {showThemes && <p>Themes apply to everyone.</p>}
          {showThemes && (
            <div className="sbh-themes">
              {themes?.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  disabled={busy}
                  onClick={() => void choose(t.id)}
                  aria-pressed={themeId === t.id}
                >
                  <img src={t.previewUrl || t.url} alt="" />
                  {t.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
