// The invite, topic and settings dialogs every call surface can open.

import { useCallState, useHuddleUi } from './context.ts';
import type { CallDialogs, DialogHandle } from './dialogs.ts';
import { ThemeDialog, ToolbarPicker } from './CallAppearance.tsx';
import { HuddleTopic } from './HuddleTopic.tsx';
import { InvitePeople } from './InvitePeople.tsx';

/** Invite, topic and settings dialogs, opened from the toolbar, its menus and the sidebar. */
function useCallDialogs() {
  const theme = React.useRef<DialogHandle>(null);
  const reaction = React.useId();
  const stickers = React.useId();
  const invite = React.useRef<DialogHandle>(null);
  const topic = React.useRef<DialogHandle>(null);
  const { openSettings } = useHuddleUi();
  const dialogs = React.useMemo<CallDialogs>(
    () => ({
      reaction,
      stickers,
      theme: () => theme.current?.open(),
      invite: () => invite.current?.open(),
      topic: () => topic.current?.open(),
      settings: openSettings,
    }),
    [openSettings, reaction, stickers],
  );
  return { dialogs, invite, topic, theme, reaction, stickers };
}

export function useCallDialogsMarkup() {
  const state = useCallState();
  const { dialogs, invite, topic, theme, reaction, stickers } = useCallDialogs();
  const markup = state.status !== 'failed' && (
    <>
      <InvitePeople handle={invite} />
      <ThemeDialog handle={theme} />
      <ToolbarPicker id={reaction} mode="reaction" />
      <ToolbarPicker id={stickers} mode="stickers" />
      <HuddleTopic handle={topic} />
    </>
  );
  return { dialogs, markup };
}
