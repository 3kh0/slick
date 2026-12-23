import { OPTS } from './parse.ts'

type OptKey = keyof typeof OPTS;
export type OptState = Partial<Record<OptKey, boolean>>;

export const isOn = (state: OptState, k: OptKey) => state[k] ?? !(OPTS[k] as { power?: boolean }).power;

export function OptionList({ store, getConfig, onToggle }: {
  store: { use(): OptState };
  getConfig: () => { showPopup?: boolean; advanced?: boolean };
  onToggle: (k: OptKey, value: boolean) => void;
}) {
  const state = store.use();
  const { showPopup, advanced } = getConfig();

  const pop = showPopup? (<>
    <strong>Popup options</strong>
    {(Object.keys(OPTS) as OptKey[])
      .filter((k) => advanced || !(OPTS[k] as { power?: boolean }).power)
      .map((k) => (
        <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={isOn(state, k)}
            onChange={(e) => onToggle(k, e.currentTarget.checked)}
          />
          {OPTS[k].nam}
        </label>
      ))}
  </>) : (<strong>Popup is disabled</strong>);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 16px' }}>
      {pop}
    </div>
  );
}
