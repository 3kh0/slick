// The huddle card at the bottom of Slack's channel sidebar, where Slack puts
// its own huddle controls, while the call is tucked away or in another window.

import { CallFailure } from './CallFailure.tsx';
import { useCallDialogsMarkup } from './CallDialogs.tsx';
import { showsSidebarCard } from './callNavigation.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { HuddleCard } from './HuddleCard.tsx';
import { MiniCall } from './MiniSwitch.tsx';
import { useAppFocus } from './useAppFocus.ts';
import { useReport } from './useToasts.ts';

export function SidebarDock() {
  const { document: uiDocument, useInlineLayout, useCallSurface } = useHuddleUi();
  const state = useCallState();
  const inlineLayout = useInlineLayout();
  const surface = useCallSurface();
  const [expanded, setExpanded] = React.useState(false);
  const [height, setHeight] = React.useState(0);
  const ref = React.useRef<HTMLDivElement>(null);
  const report = useReport();
  const { dialogs, markup } = useCallDialogsMarkup();
  const focused = useAppFocus(uiDocument.defaultView!);
  // Beside the huddle's own window, the card is only a reminder until you come back to Slack.
  const compact = surface === 'popout' && !focused;
  const visible = showsSidebarCard({ status: state.status, surface, inlineLayout });
  if ((!visible || state.status === 'failed') && expanded) setExpanded(false);

  React.useLayoutEffect(() => {
    const element = ref.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return setHeight(0);
    const observer = new view.ResizeObserver(() => setHeight(Math.ceil(element.getBoundingClientRect().height)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  if (!visible) return null;
  return (
    <div className="sbh-dock" data-compact={compact || undefined} ref={ref} role="region" aria-label="Huddle">
      {state.status === 'failed' ? (
        <CallFailure />
      ) : (
        <>
          {expanded && !compact && <MiniCall source="sidebar" />}
          <HuddleCard
            expanded={expanded && !compact}
            onToggle={() => setExpanded(!expanded)}
            dialogs={dialogs}
            onControlError={report}
          />
        </>
      )}
      {markup}
      {/* Slack's own huddle card makes room at the end of the channel list through this variable. */}
      <style>{`body .p-ia4_client { --huddlesWorkspaceHeight: ${height}px; }`}</style>
    </div>
  );
}
