// The Huddle tab at the top of Slack's left rail while you're in a huddle.

import { useCallState } from './context.ts';
import { Icon } from './icons.tsx';
import { useThreadUnread } from './ThreadPane.tsx';

/** Headphones and "Huddle" like Slack's own tabs, a green dot while someone talks, and new chat replies. */
export function RailTabTitle() {
  const state = useCallState();
  const unread = useThreadUnread();
  const talking = [...state.speaking].some((userId) => userId !== state.localUserId);
  return (
    <>
      <div className="p-tab_rail__button__icon">
        <div className="p-tab_rail__button__icon_inner sbh-rail-icon">
          <Icon name="headphones" size={20} />
          {talking && <span className="sbh-rail-live" />}
        </div>
      </div>
      {unread > 0 && (
        <span aria-hidden="true" className="c-badge c-badge--circle c-badge--themed sbh-rail-badge">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
      <div className="p-tab_rail__button__label">Huddle</div>
      <div aria-hidden="true" className="p-tab_rail__shortcut_hint">
        H
      </div>
    </>
  );
}
