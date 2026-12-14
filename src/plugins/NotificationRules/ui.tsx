import type { ElementsAPI } from '../../app/api/elements.ts';

let context: React.Context<ElementsAPI | null> | undefined;
// React is only global once the plugin starts, not when this module loads.
export const elementsContext = () => (context ??= React.createContext<ElementsAPI | null>(null));

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const ui = React.useContext(elementsContext());
  return ui ? <ui.SvgIcon name={name} size={size} inline /> : null;
}

export function IconButton({
  icon,
  label,
  ...rest
}: { icon: string; label: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'>) {
  return (
    <button type="button" className="c-button-unstyled nr-icon" aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export function Button({
  kind = 'outline',
  icon,
  children,
  ...rest
}: { kind?: 'outline' | 'primary'; icon?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'>) {
  return (
    <button type="button" className={`c-button c-button--${kind} c-button--small nr-button`} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function Select({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  change: (value: string) => void;
}) {
  return (
    <span className="nr-select">
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(options).map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </span>
  );
}

export function Switch({ checked, label, change }: { checked: boolean; label: string; change: (on: boolean) => void }) {
  return (
    <span className="c-switch c-switch--small nr-switch">
      <input
        className="c-switch__input"
        type="checkbox"
        role="switch"
        checked={checked}
        aria-label={label}
        title={label}
        onChange={(e) => change(e.currentTarget.checked)}
      />
      <span className="c-switch__visual" />
    </span>
  );
}

export function Check({
  checked,
  change,
  disabled,
  children,
}: {
  checked: boolean;
  change: (on: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="nr-check">
      <input
        type="checkbox"
        className="c-input_checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => change(e.target.checked)}
      />
      {children}
    </label>
  );
}
