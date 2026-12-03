import { buttonName, type ButtonConfig, type Mode, MODES, PINNED, type ToolbarConfig } from './helpers.ts';

export type EditorHost = {
  store: { get(): ToolbarConfig; use(): ToolbarConfig };
  update(next: ToolbarConfig): void;
  reset(): void;
};

export function ToolbarEditor({ plugin }: { plugin: EditorHost }) {
  const { buttons } = plugin.store.use();
  const movable = buttons.filter((button) => !PINNED.includes(button.id));
  const rows = [
    ...buttons.filter((button) => button.id === PINNED[0]),
    ...movable,
    ...buttons.filter((button) => button.id === PINNED[1]),
  ];
  const setMode = (id: string, mode: Mode) =>
    plugin.update({
      buttons: plugin.store.get().buttons.map((button) => (button.id === id ? { ...button, mode } : button)),
    });
  const move = (button: ButtonConfig, direction: number) => {
    const current = plugin.store.get().buttons;
    const peers = current.filter((entry) => !PINNED.includes(entry.id));
    const neighbor = peers[peers.findIndex((entry) => entry.id === button.id) + direction];
    if (!neighbor) return;
    const next = [...current];
    const from = next.findIndex((entry) => entry.id === button.id);
    const to = next.findIndex((entry) => entry.id === neighbor.id);
    [next[from], next[to]] = [next[to], next[from]];
    plugin.update({ buttons: next });
  };

  return (
    <div className="slick-hfa-editor">
      <p className="slick-hfa-hint">
        Choose when each toolbar button shows and reorder them. With nothing set to Always, hovering a message shows no
        toolbar at all. Buttons Slack adds later appear here once you've seen them.
      </p>
      {rows.map((button) => {
        const name = buttonName(button);
        const index = movable.indexOf(button);
        return (
          <div key={button.id} className="slick-hfa-row" data-button-id={button.id}>
            <span className="slick-hfa-order">
              {index >= 0 && (
                <>
                  <button
                    type="button"
                    aria-label={`Move ${name} earlier`}
                    disabled={index === 0}
                    onClick={() => move(button, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${name} later`}
                    disabled={index === movable.length - 1}
                    onClick={() => move(button, 1)}
                  >
                    ↓
                  </button>
                </>
              )}
            </span>
            <span className="slick-hfa-name" title={name}>
              {name}
            </span>
            <select
              className="slick-hfa-mode"
              value={button.mode}
              aria-label={`When ${name} shows`}
              onChange={(event) => setMode(button.id, event.currentTarget.value as Mode)}
            >
              {MODES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      <button type="button" className="slick-hfa-reset" onClick={() => plugin.reset()}>
        Reset to defaults
      </button>
    </div>
  );
}
