import { Icon } from './icons.tsx';

export function RailTabTitle() {
  return (
    <>
      <div className="p-tab_rail__button__icon">
        <div className="p-tab_rail__button__icon_inner">
          <Icon name="headphones" size={20} />
        </div>
      </div>
      <div className="p-tab_rail__button__label">Huddle</div>
      <div aria-hidden="true" className="p-tab_rail__shortcut_hint">
        H
      </div>
    </>
  );
}
