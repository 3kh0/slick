// The invite, topic and settings dialogs every call surface can open, and where control failures go.

import type { CallLog } from '../callLog.ts';
import { useCallState, useHuddleUi } from './context.ts';
import type { CallDialogs, DialogHandle } from './dialogs.ts';
import { ThemeDialog, ToolbarPicker } from './CallAppearance.tsx';
import { HuddleTopic } from './HuddleTopic.tsx';
import { InvitePeople } from './InvitePeople.tsx';

const NOTICE_MS = 6_000;

/** A control failure (camera blocked, picker cancelled…), shown briefly in the window and kept in the log. */
export function useNotice(log: CallLog) {
  const [notice, setNotice] = React.useState('');
  React.useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const report = React.useCallback(
    (prefix: string, error: unknown) => {
      const message = `${prefix}: ${(error as Error)?.message ?? String(error)}`;
      log.add('warn', message);
      setNotice(message);
    },
    [log],
  );
  return { notice, report };
}

/** Invite, topic and settings dialogs, opened from the toolbar, its menus and the sidebar. */
function useCallDialogs() {
  const theme = React.useRef<DialogHandle>(null);
  const reaction = React.useRef<DialogHandle>(null);
  const stickers = React.useRef<DialogHandle>(null);
  const invite = React.useRef<DialogHandle>(null);
  const topic = React.useRef<DialogHandle>(null);
  const { openSettings } = useHuddleUi();
  const dialogs = React.useMemo<CallDialogs>(
    () => ({
      reaction: () => reaction.current?.open(),
      stickers: () => stickers.current?.open(),
      theme: () => theme.current?.open(),
      invite: () => invite.current?.open(),
      topic: () => topic.current?.open(),
      settings: openSettings,
    }),
    [openSettings],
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
      <ToolbarPicker handle={reaction} mode="reaction" />
      <ToolbarPicker handle={stickers} mode="stickers" />
      <HuddleTopic handle={topic} />
    </>
  );
  return { dialogs, markup };
}
