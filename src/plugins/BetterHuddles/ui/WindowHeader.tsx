import type { CallState } from '../huddleCall.ts';
import type { StageEntry } from '../media/stageLayout.ts';
import { memberDisplayName } from './callText.ts';
import { useHuddleUi } from './context.ts';
import { ElapsedTime } from './ElapsedTime.tsx';
import { Avatar } from './HuddleCard.tsx';
import { Icon, type IconName } from './icons.tsx';
import { SignalIndicator } from './SignalIndicator.tsx';
import type { useStageView } from './Stage.tsx';
import { useControlTip } from './useControlTip.ts';

interface HeaderButtonProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
}

function HeaderButton({ label, icon, onClick, pressed }: HeaderButtonProps) {
  return (
    <button
      type="button"
      className="sbh-header-button"
      onClick={onClick}
      aria-label={label}
      {...useControlTip(label)}
      aria-pressed={pressed}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

function WindowButtons({ fullscreen, onToggleFullscreen }: { fullscreen: boolean; onToggleFullscreen: () => void }) {
  const { surface, moveCall } = useHuddleUi();
  if (fullscreen) return <HeaderButton label="Exit full screen" icon="minimize" onClick={onToggleFullscreen} />;
  return (
    <>
      <HeaderButton label="Picture in picture" icon="picture-in-picture-2" onClick={() => moveCall('pip')} />
      {surface === 'popout' ? (
        <HeaderButton label="Move into Slack" icon="minimize-2" onClick={() => moveCall('slack')} />
      ) : (
        <HeaderButton label="Pop out" icon="square-arrow-out-up-right" onClick={() => moveCall('popout')} />
      )}
      <HeaderButton label="Full screen" icon="maximize" onClick={onToggleFullscreen} />
    </>
  );
}

function FocusButton({ entry, pressed, select }: { entry: StageEntry; pressed: boolean; select: () => void }) {
  const name = memberDisplayName(useHuddleUi().useMember(entry.userId ?? ''));
  const label = entry.pinned ? 'Focus on ' + name : 'Show screen shared by ' + name;
  return (
    <button
      type="button"
      className="sbh-header-button sbh-focus-button"
      aria-label={label}
      {...useControlTip(pressed ? 'Return to the participant strip' : label)}
      aria-pressed={pressed}
      onClick={select}
    >
      <Avatar userId={entry.userId} size={22} speaking={false} />
      <span className="sbh-focus-badge">
        <Icon name={entry.pinned ? 'pin' : 'monitor-up'} size={12} />
      </span>
    </button>
  );
}

function StageSwitcher({ view }: { view: ReturnType<typeof useStageView> }) {
  const { featured, select, chosen } = view;
  if (!featured.length) return null;
  const subject = featured.every((entry) => entry.pinned)
    ? 'pinned people'
    : featured.some((entry) => entry.pinned)
      ? 'pins and screens'
      : 'screens';
  return (
    <div className="sbh-share-switch" role="group" aria-label="Huddle layout">
      <HeaderButton
        label="Show everyone in a grid"
        icon="grid-2x2"
        pressed={chosen === 'grid'}
        onClick={() => select('grid')}
      />
      <HeaderButton
        label={`Show ${subject} with a participant strip`}
        icon="participant-strip"
        pressed={chosen === 'shares'}
        onClick={() => select('shares')}
      />

      <div className="sbh-focus-list">
        {featured.map((entry) => (
          <FocusButton
            key={entry.key}
            entry={entry}
            pressed={chosen === entry.key}
            select={() => select(chosen === entry.key ? 'shares' : entry.key)}
          />
        ))}
      </div>
    </div>
  );
}

function CallStatus({ state }: { state: CallState }) {
  if (state.status === 'failed') return 'Not connected';
  if (state.status !== 'connected') return state.rejoining ? 'Rejoining…' : 'Connecting…';
  if (state.reconnecting) return 'Reconnecting…';
  return <ElapsedTime connectedAt={state.connectedAt} />;
}

interface WindowHeaderProps {
  headerRef: React.RefObject<HTMLElement | null>;
  view: ReturnType<typeof useStageView>;
  editTopic: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}

export function WindowHeader({ headerRef, view, editTopic, fullscreen, onToggleFullscreen }: WindowHeaderProps) {
  const { conversationLabel, openChannel, useTopic } = useHuddleUi();
  const { state } = view;
  const channel = conversationLabel(state.channelId);
  const topic = useTopic();
  return (
    <header ref={headerRef} className="sbh-header">
      <div className="sbh-where">
        <button type="button" className="sbh-where-name" title={channel} onClick={() => void openChannel()}>
          {channel}
        </button>
        {topic && (
          <button type="button" className="sbh-where-name sbh-topic-name" title={topic} onClick={editTopic}>
            {topic}
          </button>
        )}
        <span className="sbh-meta">
          <CallStatus state={state} />
        </span>
        {state.status === 'connected' && <SignalIndicator />}
      </div>
      <StageSwitcher view={view} />
      {state.status !== 'failed' && (
        <div className="sbh-header-end">
          <WindowButtons fullscreen={fullscreen} onToggleFullscreen={onToggleFullscreen} />
        </div>
      )}
    </header>
  );
}
