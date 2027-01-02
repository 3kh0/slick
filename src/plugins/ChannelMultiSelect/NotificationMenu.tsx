import type { SlickAPI } from '$slick';
import { notificationSettings, tomorrow, type NotificationAction } from './notifications.ts';

type Props = { api: SlickAPI; ids: Set<string>; act: (action: NotificationAction) => void; hideMuted: boolean };

export function NotificationMenu({ api, ids, act, hideMuted }: Props) {
  const { SvgIcon } = api.elements;
  const [more, setMore] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const submenu = React.useRef<HTMLDivElement>(null);
  const state = api.redux.getRawState();
  const { current, duration, separateMobile } = notificationSettings(state, ids);
  const choices = [
    ['everything', 'All new posts', 'notifications-all-new-posts'],
    ['mentions_dms', 'Just mentions', 'notifications'],
    ['mute', hideMuted ? 'Mute and hide' : 'Mute channel', 'notifications-off'],
  ] as const;

  React.useLayoutEffect(() => {
    const node = submenu.current;
    if (!node) return;
    const rect = trigger.current!.getBoundingClientRect();
    const left = rect.right + node.offsetWidth <= window.innerWidth ? rect.right : rect.left - node.offsetWidth;
    node.style.left = Math.max(4, left) + 'px';
    node.style.top = Math.max(4, Math.min(rect.top - 6, window.innerHeight - node.offsetHeight - 6)) + 'px';
  }, [more]);

  function check(checked: boolean) {
    return (
      checked && (
        <span className="slick-cms-tick">
          <SvgIcon name="check" size={16} />
        </span>
      )
    );
  }

  return (
    <>
      <div className="c-menu_item__header">Notify you about…</div>
      {choices.map(([level, label, icon]) => (
        <button
          type="button"
          key={level}
          className="c-menu_item__button"
          aria-pressed={current === level}
          onMouseEnter={() => setMore(false)}
          onClick={() =>
            act(
              level === 'mute'
                ? { type: 'notify', level: current === 'mute' ? 'unmute' : 'mute' }
                : { type: 'notify', level, separateMobile },
            )
          }
        >
          {check(current === level)}
          <SvgIcon name={icon} size={18} />
          {label}
        </button>
      ))}
      <div
        onMouseEnter={() => setMore(true)}
        onMouseLeave={() => setMore(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' && more) {
            setMore(false);
            trigger.current?.focus();
          }
          if (e.key === 'ArrowRight') {
            setMore(true);
            requestAnimationFrame(() => submenu.current?.querySelector('button')?.focus());
          }
        }}
      >
        <button
          type="button"
          ref={trigger}
          className="c-menu_item__button"
          aria-expanded={more}
          onClick={() => setMore(true)}
        >
          More options
          <span className="slick-cms-chevron" />
        </button>
        {more && (
          <div ref={submenu} className="slick-cms-temporary">
            <div className="c-menu_item__header">Temporarily mute…</div>
            {(['tomorrow', 'hour'] as const).map((value) => (
              <button
                type="button"
                key={value}
                className="c-menu_item__button"
                aria-pressed={duration === value}
                onClick={() =>
                  act({
                    type: 'notify',
                    level: 'temporary',
                    until:
                      value === 'hour'
                        ? Math.floor(Date.now() / 1000) + 3600
                        : tomorrow(api.redux.getRawState().userPrefs ?? {}, new Date()),
                  })
                }
              >
                {check(duration === value)}
                {value === 'hour' ? '1 hour' : 'Until tomorrow'}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
