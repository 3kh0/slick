import { reactionChips, type Burst } from './reactionChips.ts';
import { useControlTip } from './useControlTip.ts';
export type { Burst } from './reactionChips.ts';
import type { Reaction } from '../media/peer.ts';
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

function Backdrop({ url }: { url: string }) {
  const [fallback, setFallback] = React.useState(false);
  if (fallback) return <img key="plain" className="sbh-backdrop-image" alt="" src={url} />;
  return (
    <img
      className="sbh-backdrop-image"
      alt=""
      crossOrigin="anonymous"
      src={url}
      onError={() => setFallback(true)}
      onLoad={({ currentTarget }) => {
        try {
          sampleTheme(currentTarget);
        } catch {
          // Keep the translucent controls if the browser blocks canvas reads.
        }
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
  return background ? <Backdrop key={background.url} url={background.url} /> : null;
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
              emoji(item.value, 'xlarge')
            )}
            <span>{item.name.split(' ')[0]}</span>
          </div>
        ))}
      </div>
      <div className="sbh-reaction-chips">
        {reactionChips(items)
          .slice(-5)
          .map(({ reaction, label, names }) => (
            <ReactionChip key={reaction.value} reaction={reaction} names={names} label={label} send={call.react}>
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
  label,
  send,
  children,
}: {
  reaction: Reaction;
  names: string[];
  label: string;
  send: (reaction: Reaction) => void;
  children: React.ReactNode;
}) {
  const who = names.join(', ');
  const what = reaction.kind === 'gif' ? 'this GIF' : `:${reaction.value}:`;
  return (
    <button
      type="button"
      aria-label={`${who} reacted with ${what}. React again`}
      {...useControlTip(who)}
      onClick={() => send(reaction)}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

export function AppearanceDialog({ mode, handle }: { mode: 'reaction' | 'theme'; handle: React.Ref<DialogHandle> }) {
  const {
    call,
    document: doc,
    getPicker,
    useSettings,
    useThemes,
    useThemeId,
    chooseTheme,
    loadThemes,
    setSetting,
  } = useHuddleUi();
  const { roomId } = useCallState();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const { showThemes, showGifs } = useSettings();
  const themes = useThemes();
  const themeId = useThemeId(roomId);
  const picking = mode === 'reaction';
  const Picker = React.useMemo(() => (open && picking ? getPicker() : null), [getPicker, open, picking]);
  const Boundary = sidebarBoundary();
  const close = () => dialog.current?.close();
  React.useImperativeHandle(handle, () => ({
    open: () => {
      setError('');
      setOpen(true);
      dialog.current?.setAttribute('closedby', 'any');
      dialog.current?.showModal();
      if (!picking) void loadThemes(roomId).catch(() => setError('Slack couldn’t load themes.'));
    },
  }));
  React.useEffect(() => {
    if (!roomId) close();
  }, [roomId]);
  const send = (reaction: Reaction) => {
    if (reaction.kind === 'gif' && (!showGifs || !isGif(reaction.value)))
      return setError('Only GIFs from GIPHY are supported.');
    try {
      call.react(reaction);
      close();
    } catch {
      setError('Couldn’t send this reaction.');
    }
  };
  const choose = async (id: string) => {
    setBusy(true);
    try {
      await chooseTheme(roomId, id);
      close();
    } catch {
      setError('Slack couldn’t change this theme.');
    } finally {
      setBusy(false);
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
  const title = picking ? 'Send a reaction' : 'Choose a theme';
  return (
    <dialog
      ref={dialog}
      className={'sbh-topic sbh-appearance sbh-' + mode}
      aria-label={title}
      onClose={() => setOpen(false)}
    >
      {open && (
        <>
          <header className="sbh-sidebar-header">
            <h2>{title}</h2>
            <button type="button" className="sbh-icon-button" onClick={close} aria-label="Close">
              <Icon name="x" size={18} />
            </button>
          </header>
          {error && <p role="alert">{error}</p>}
          {picking ? (
            <Boundary fallback={quick}>
              {Picker && doc.defaultView ? (
                <Picker view={doc.defaultView} gifs={showGifs} send={send} close={close} />
              ) : (
                quick
              )}
            </Boundary>
          ) : (
            <>
              <label className="sbh-settings-toggle">
                <input
                  type="checkbox"
                  checked={showThemes}
                  onChange={(e) => void setSetting('showThemes', e.currentTarget.checked)}
                />
                Show themes for me
              </label>
              {showThemes && <p>Choosing a theme changes it for everyone in the huddle.</p>}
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
        </>
      )}
    </dialog>
  );
}
