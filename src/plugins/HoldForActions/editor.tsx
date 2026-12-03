import {
  buttonIcon,
  buttonName,
  type ButtonConfig,
  isPinned,
  type Mode,
  MORE_ACTIONS,
  placeButton,
  QUICK_REACTIONS,
  type ToolbarConfig,
} from './helpers.ts';

export type EditorHost = {
  store: { get(): ToolbarConfig; use(): ToolbarConfig };
  keyName: { use(): string };
  update(next: ToolbarConfig): void;
  reset(): void;
  Icon: React.ComponentType<{ name: string; size?: number }>;
};

type Drag = { id: string; x: number; y: number; moved: boolean };

function rowOf(config: ToolbarConfig): ButtonConfig[] {
  const shown = config.buttons.filter((button) => button.mode !== 'hidden');
  return [
    ...shown.filter((button) => button.id === QUICK_REACTIONS),
    ...shown.filter((button) => !isPinned(button.id)),
    ...shown.filter((button) => button.id === MORE_ACTIONS),
  ];
}

const inside = (rect: DOMRect | undefined, x: number, y: number, slack = 0) =>
  !!rect && x >= rect.left - slack && x <= rect.right + slack && y >= rect.top - slack && y <= rect.bottom + slack;

export function ToolbarEditor({ plugin }: { plugin: EditorHost }) {
  const saved = plugin.store.use();
  const key = plugin.keyName.use();
  const { Icon } = plugin;
  const [preview, setPreview] = React.useState<ToolbarConfig | null>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [focusId, setFocusId] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const rowRef = React.useRef<HTMLDivElement>(null);
  const trayRef = React.useRef<HTMLDivElement>(null);
  const tiles = React.useRef(new Map<string, HTMLButtonElement>());
  const previewRef = React.useRef<ToolbarConfig | null>(null);
  const suppressClick = React.useRef(false);

  const config = preview ?? saved;
  const row = rowOf(config);
  const hidden = config.buttons.filter((button) => button.mode === 'hidden');
  const idle = row.filter((button) => button.mode === 'always');
  const movable = row.filter((button) => !isPinned(button.id));

  const commit = (next: ToolbarConfig, id: string, message: string) => {
    plugin.update(next);
    setFocusId(id);
    setAnnouncement(message);
  };
  const toggle = (button: ButtonConfig) => {
    const name = buttonName(button);
    if (button.mode === 'hidden')
      return commit(placeButton(saved, button.id, 'hold', movable.length), button.id, `${name} shown`);
    const mode: Mode = button.mode === 'always' ? 'hold' : 'always';
    commit(
      placeButton(saved, button.id, mode),
      button.id,
      mode === 'always' ? `${name} always shows` : `${name} shows while holding ${key}`,
    );
  };

  React.useLayoutEffect(() => {
    if (!focusId) return;
    tiles.current.get(focusId)?.focus();
    setFocusId(null);
  }, [focusId]);

  React.useEffect(() => {
    if (!drag) return;
    const view = rowRef.current?.ownerDocument.defaultView ?? window;
    const onMove = (event: PointerEvent) => {
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      const base = plugin.store.get();
      const button = base.buttons.find((entry) => entry.id === drag.id);
      if (!button) return;
      let next: ToolbarConfig | null = null;
      if (inside(trayRef.current?.getBoundingClientRect(), event.clientX, event.clientY, 8)) {
        next = placeButton(base, drag.id, 'hidden');
      } else if (inside(rowRef.current?.getBoundingClientRect(), event.clientX, event.clientY, 24)) {
        const mode = button.mode === 'hidden' ? 'hold' : button.mode;
        if (isPinned(drag.id)) next = placeButton(base, drag.id, mode);
        else {
          const others = rowOf(base).filter((entry) => !isPinned(entry.id) && entry.id !== drag.id);
          const index = others.findIndex((entry) => {
            const rect = tiles.current.get(entry.id)?.getBoundingClientRect();
            return !!rect && event.clientX < rect.left + rect.width / 2;
          });
          next = placeButton(base, drag.id, mode, index < 0 ? others.length : index);
        }
      }
      previewRef.current = next;
      setPreview(next);
    };
    const end = (event: PointerEvent) => {
      const next = previewRef.current;
      if (drag.moved) {
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false));
      }
      if (next && drag.moved && event.type === 'pointerup') {
        const button = next.buttons.find((entry) => entry.id === drag.id);
        commit(
          next,
          drag.id,
          button?.mode === 'hidden' ? `${buttonName(button)} hidden` : `${button ? buttonName(button) : ''} moved`,
        );
      }
      previewRef.current = null;
      setPreview(null);
      setDrag(null);
    };
    view.addEventListener('pointermove', onMove);
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
    return () => {
      view.removeEventListener('pointermove', onMove);
      view.removeEventListener('pointerup', end);
      view.removeEventListener('pointercancel', end);
    };
  }, [drag, plugin]);

  const onKeyDown = (button: ButtonConfig, event: React.KeyboardEvent) => {
    const name = buttonName(button);
    const index = movable.indexOf(button);
    let next: ToolbarConfig | null = null;
    let message = '';
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && index >= 0) {
      const to = index + (event.key === 'ArrowLeft' ? -1 : 1);
      if (to < 0 || to >= movable.length) return;
      next = placeButton(saved, button.id, button.mode, to);
      message = `${name} moved to position ${to + 1}`;
    } else if (
      (event.key === 'Delete' || event.key === 'Backspace' || event.key === 'ArrowDown') &&
      button.mode !== 'hidden'
    ) {
      next = placeButton(saved, button.id, 'hidden');
      message = `${name} hidden`;
    } else if (event.key === 'ArrowUp' && button.mode === 'hidden') {
      next = placeButton(saved, button.id, 'hold', movable.length);
      message = `${name} shown`;
    } else return;
    event.preventDefault();
    commit(next, button.id, message);
  };

  const tile = (button: ButtonConfig, interactive = true) => {
    const name = buttonName(button);
    const icon = buttonIcon(button);
    const state =
      button.mode === 'hidden' ? 'hidden' : button.mode === 'always' ? 'always shows' : `shows while holding ${key}`;
    const className = [
      'slick-hfa-tile',
      button.mode === 'always' && 'slick-hfa-tile--always',
      drag?.moved && drag.id === button.id && 'slick-hfa-tile--dragging',
    ]
      .filter(Boolean)
      .join(' ');
    const content = icon ? <Icon name={icon} size={20} /> : <span className="slick-hfa-tile-text">{name[0]}</span>;
    if (!interactive)
      return (
        <span key={button.id} className={className} title={name}>
          {content}
        </span>
      );
    return (
      <button
        key={button.id}
        ref={(element) => {
          if (element) tiles.current.set(button.id, element);
          else tiles.current.delete(button.id);
        }}
        type="button"
        className={className}
        title={`${name}: ${state}`}
        aria-label={`${name}, ${state}`}
        aria-pressed={button.mode === 'always'}
        data-button-id={button.id}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();
          setDrag({ id: button.id, x: event.clientX, y: event.clientY, moved: false });
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          toggle(button);
        }}
        onKeyDown={(event) => onKeyDown(button, event)}
      >
        {content}
      </button>
    );
  };

  return (
    <div className="slick-hfa-editor">
      <p className="slick-hfa-hint">
        Drag icons to reorder them or into Hidden. Click an icon to pin it so it shows without holding {key}. With the
        keyboard, use the arrow keys to move, Enter to pin and Delete to hide.
      </p>
      <span className="slick-hfa-label">Holding {key}</span>
      <div ref={rowRef} className="slick-hfa-toolbar" role="group" aria-label={`Toolbar while holding ${key}`}>
        {row.map((button) => tile(button))}
      </div>
      <span className="slick-hfa-label">Without {key}</span>
      <div className="slick-hfa-toolbar slick-hfa-toolbar--preview" aria-hidden="true">
        {idle.length ? (
          idle.map((button) => tile(button, false))
        ) : (
          <span className="slick-hfa-empty">No toolbar until you hold {key}</span>
        )}
      </div>
      <span className="slick-hfa-label">Hidden</span>
      <div
        ref={trayRef}
        className={`slick-hfa-tray${drag?.moved ? ' slick-hfa-tray--active' : ''}`}
        role="group"
        aria-label="Hidden buttons"
      >
        {hidden.length ? (
          hidden.map((button) => tile(button))
        ) : (
          <span className="slick-hfa-empty">Drag icons here to hide them</span>
        )}
      </div>
      <p className="slick-hfa-hint">
        Only buttons Slack has shown you are listed. Hover messages in a channel and in a thread to fill it in.
      </p>
      <p className="slick-hfa-announcement" role="status">
        {announcement}
      </p>
      <button type="button" className="slick-hfa-reset" onClick={() => plugin.reset()}>
        Reset to defaults
      </button>
    </div>
  );
}
