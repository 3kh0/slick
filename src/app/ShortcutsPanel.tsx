import { actionComboFromEvent } from '../shared/shortcut.ts';
import { registeredShortcuts, shortcutCombos, type RegisteredShortcut } from './api/shortcuts.ts';
import type { ConfigStore } from './configStore.ts';
import { ShortcutField } from './ShortcutField.tsx';
import type { SlickAPI } from '$slick';

export function ShortcutsPanel({
  config,
  pluginName,
  Tooltip,
}: {
  config: ConfigStore;
  pluginName: (id: string) => string;
  Tooltip: SlickAPI['elements']['Tooltip'];
}) {
  const shortcuts = registeredShortcuts.use();
  const [, render] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => config.onConfigChange(render), [config]);
  const [recording, setRecording] = React.useState<string | null>(null);
  const mac = /Mac/.test(navigator.userAgent);
  const overrides = config.shortcutOverrides;
  const rows = shortcuts.toSorted((a, b) => pluginName(a.plugin).localeCompare(pluginName(b.plugin)));

  const taken = (combo: string, own: RegisteredShortcut) => {
    const other = shortcuts.find(
      (shortcut) => shortcut.key !== own.key && shortcutCombos(shortcut, overrides).includes(combo),
    );
    return other && `Already used by ${pluginName(other.plugin)}: ${other.title}`;
  };

  return (
    <div className="slick-settings">
      <div className="slick-settings__section-head">
        <h3 className="slick-settings__section-title">Shortcuts</h3>
        {Object.keys(overrides).length > 0 && (
          <button
            type="button"
            className="c-button c-button--outline c-button--small"
            onClick={() => void config.resetShortcuts()}
          >
            Reset all
          </button>
        )}
      </div>
      <div className="slick-settings__hint">
        Click a shortcut to change it. Plugins that are on list their shortcuts here.
      </div>
      {rows.map((shortcut) => {
        const combos = shortcutCombos(shortcut, overrides);
        return (
          <div className="slick-shortcuts__row" key={shortcut.key}>
            <div>
              <div>{shortcut.title}</div>
              <div className="slick-settings__hint">
                {pluginName(shortcut.plugin)}
                {shortcut.when && ` · ${shortcut.when}`}
              </div>
            </div>
            <div className="slick-shortcuts__keys">
              {[...combos, ''].map((combo, index) => {
                const slot = `${shortcut.key}:${index}`;
                const field = (
                  <ShortcutField
                    key={slot}
                    shortcut={combo || undefined}
                    title="Change shortcut"
                    recording={recording === slot}
                    setRecording={(on) => setRecording(on ? slot : null)}
                    mac={mac}
                    Tooltip={Tooltip}
                    className="slick-shortcuts__key"
                    read={actionComboFromEvent}
                    conflict={(next) => taken(next, shortcut)}
                    onChange={(next) => {
                      const changed = [...combos];
                      if (next) changed[index] = next;
                      else changed.splice(index, 1);
                      void config.setShortcut(shortcut.key, [...new Set(changed)]);
                    }}
                  />
                );
                if (combo || recording === slot) return field;
                return (
                  <button
                    key={slot}
                    type="button"
                    className="c-button-unstyled slick-shortcuts__add"
                    aria-label={`Add a shortcut for ${shortcut.title}`}
                    onClick={() => setRecording(slot)}
                  >
                    +
                  </button>
                );
              })}
              {Array.isArray(overrides[shortcut.key]) && (
                <button
                  type="button"
                  className="c-button-unstyled slick-shortcuts__add"
                  onClick={() => void config.setShortcut(shortcut.key, null)}
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
