import type { Reaction } from '../media/peer.ts';
import { isGif } from '../media/giphy.ts';
import { useHuddleUi, useCallState } from './context.ts';
import type { DialogHandle } from './dialogs.ts';
import { Icon } from './icons.tsx';
import { sidebarBoundary } from './ThreadPane.tsx';

export type Theme = { id: string; url: string; previewUrl: string; name: string };
export type Burst = Reaction & { id: number; name: string; position: number };
export type PickerProps = { view: Window; send: (r: Reaction) => void; close: () => void; gifs: boolean };
export function CallBackdrop() {
  const { useSettings, useThemes, useThemeId, useBursts, renderEmoji } = useHuddleUi();
  const { roomId } = useCallState();
  const cfg = useSettings();
  const themes = useThemes();
  const id = useThemeId(roomId);
  const background = cfg.showThemes && Array.isArray(themes) && themes.find((x) => x.id === id);
  const reactions = useBursts();
  const Boundary = sidebarBoundary();
  return (
    <>
      {background && <img className="sbh-backdrop-image" alt="" src={background.url} />}
      {cfg.showReactions && reactions.length > 0 && (
        <div className="sbh-bursts" aria-hidden="true">
          {reactions.map((item) =>
            item.kind === 'gif' && !cfg.showGifs ? null : (
              <div
                key={item.id}
                className={'sbh-burst' + (cfg.animateReactions ? ' sbh-rise' : '')}
                style={{ left: item.position + '%' }}
              >
                {item.kind === 'gif' ? (
                  <img alt="" src={item.value} referrerPolicy="no-referrer" />
                ) : (
                  <Boundary fallback={null}>{renderEmoji(item.value)}</Boundary>
                )}
                <span>{item.name}</span>
              </div>
            ),
          )}
        </div>
      )}
    </>
  );
}

export function AppearanceDialog({ mode, handle }: { mode: 'reaction' | 'theme'; handle: React.Ref<DialogHandle> }) {
  const { call, document: doc, getPicker, useSettings, useThemes, useThemeId, chooseTheme, loadThemes } = useHuddleUi();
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
      dialog.current?.showModal();
      if (!picking) void loadThemes(roomId).catch(() => setError('Slack couldn’t load themes.'));
    },
  }));
  React.useEffect(() => {
    if (!roomId || (!picking && !showThemes)) close();
  }, [roomId, picking, showThemes]);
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
              <p>Everyone in the huddle will see this theme.</p>
              <div className="sbh-themes">
                <button type="button" disabled={busy} onClick={() => void choose('')} aria-pressed={!themeId}>
                  No theme
                </button>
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
            </>
          )}
        </>
      )}
    </dialog>
  );
}
