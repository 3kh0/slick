import { Icon } from './icons.tsx';

export function SettingsSelect(props: React.ComponentProps<'select'>) {
  return (
    <span className="sbh-select-wrap">
      <select {...props} className="sbh-select" />
      <Icon name="chevron-down" size={18} />
    </span>
  );
}
