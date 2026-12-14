// The huddle card at the bottom of Slack's channel sidebar, where Slack puts
// its own huddle controls, while the call is tucked away or in another window.

import { showsSidebarCard } from './callNavigation.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { HuddleCard, SpeakerView } from './HuddleCard.tsx';

export function SidebarDock() {
  const { useInlineLayout, useCallSurface } = useHuddleUi();
  const state = useCallState();
  const inlineLayout = useInlineLayout();
  const surface = useCallSurface();
  const [expanded, setExpanded] = React.useState(false);
  const [height, setHeight] = React.useState(0);
  const ref = React.useRef<HTMLDivElement>(null);
  const visible = showsSidebarCard({ status: state.status, surface, inlineLayout });
  if (!visible && expanded) setExpanded(false);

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
    <div className="sbh-dock" ref={ref} role="region" aria-label="Huddle">
      {expanded && <SpeakerView source="sidebar" avatarSize={64} />}
      <HuddleCard expanded={expanded} onToggle={() => setExpanded(!expanded)} />
      {/* Slack's own huddle card makes room at the end of the channel list through this variable. */}
      <style>{`body .p-ia4_client { --huddlesWorkspaceHeight: ${height}px; }`}</style>
    </div>
  );
}
