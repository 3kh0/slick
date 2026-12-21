// The invite, topic and settings dialogs every call surface can open, and where control failures go.

import type { CallLog } from '../callLog.ts';
import { useCallState } from './context.ts';
import type { CallDialogs, DialogHandle } from './dialogs.ts';
import { HuddleTopic } from './HuddleTopic.tsx';
import { InvitePeople } from './InvitePeople.tsx';
import { SettingsDialog, type SettingsHandle } from './SettingsDialog.tsx';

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
  const invite = React.useRef<DialogHandle>(null);
  const topic = React.useRef<DialogHandle>(null);
  const settings = React.useRef<SettingsHandle>(null);
  const dialogs = React.useMemo<CallDialogs>(
    () => ({
      invite: () => invite.current?.open(),
      topic: () => topic.current?.open(),
      settings: (section) => settings.current?.open(section),
    }),
    [],
  );
  return { dialogs, invite, topic, settings };
}

export function useCallDialogsMarkup(report: (prefix: string, error: unknown) => void) {
  const state = useCallState();
  const { dialogs, invite, topic, settings } = useCallDialogs();
  const markup = state.status !== 'failed' && (
    <>
      <InvitePeople handle={invite} />
      <HuddleTopic handle={topic} />
      <SettingsDialog handle={settings} onControlError={report} />
    </>
  );
  return { dialogs, markup };
}
