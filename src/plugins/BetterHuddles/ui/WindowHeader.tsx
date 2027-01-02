import { settings } from '../meta.ts';
import type { CallState } from '../huddleCall.ts';
import { useHuddleUi } from './context.ts';
import { ElapsedTime } from './ElapsedTime.tsx';
import { focusChoices } from './featured.ts';
import { FOCUS_SLOT, FocusButton, HeaderButton, MoreChoices } from './FocusButtons.tsx';
import { Menu, MenuHeading, MenuItem, usePopover } from './Menu.tsx';
import { SignalIndicator } from './SignalIndicator.tsx';
import type { useStageView } from './Stage.tsx';
import { useElementSize } from './useElementSize.ts';

type StageView = ReturnType<typeof useStageView>;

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

function StageSwitcher({ view }: { view: StageView }) {
  const { featured, select, chosen } = view;
  const { useSettings, setSetting } = useHuddleUi();
  const { participantSide } = useSettings();
  const { open, setOpen, ref } = usePopover();
  const close = () => {
    setOpen(false);
    ref.current?.querySelector<HTMLElement>('[aria-pressed=true], [data-selected]')?.focus();
  };
  const menu = { open, toggle: () => setOpen(!open) };
  React.useEffect(() => setOpen(false), [chosen]);
  const list = React.useRef<HTMLDivElement>(null);
  const { width } = useElementSize(list);
  const choices = featured.length === 1 && !featured[0].pinned ? [] : featured;
  const { visible, more } = focusChoices(choices, chosen, Math.max(1, Math.round(width / FOCUS_SLOT)));
  const subject = featured.every((entry) => entry.pinned)
    ? 'pinned people'
    : featured.some((entry) => entry.pinned)
      ? 'pins and screens'
      : 'screens';
  return (
    <div
      ref={ref}
      className="sbh-share-switch"
      role="group"
      aria-label="Huddle layout"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <HeaderButton
        label="Show everyone in a grid"
        icon="grid-2x2"
        pressed={chosen === 'grid'}
        onClick={() => select('grid')}
      />
      <HeaderButton
        label={chosen === 'shares' ? 'Participant strip position' : `Show ${subject} with a participant strip`}
        menuOpen={chosen === 'shares' ? open : undefined}
        icon="participant-strip"
        pressed={chosen === 'shares'}
        onClick={chosen === 'shares' ? menu.toggle : () => select('shares')}
      />

      <div
        ref={list}
        className="sbh-focus-list"
        style={{ width: choices.length * FOCUS_SLOT, display: choices.length ? undefined : 'none' }}
      >
        {visible.map((entry) => (
          <FocusButton key={entry.key} entry={entry} view={view} menu={menu} />
        ))}
        {!!more.length && <MoreChoices entries={more} view={view} menu={menu} />}
      </div>
      {open && (
        <Menu label="Participant strip position" onClose={close} className="sbh-focus-menu">
          <MenuHeading>Participant strip</MenuHeading>
          {settings.participantSide.options.map(({ value, label }) => (
            <MenuItem
              key={value}
              role="menuitemradio"
              label={label}
              checked={participantSide === value}
              onSelect={() => {
                close();
                view.revealStrip(value !== 'hidden');
                void setSetting('participantSide', value);
              }}
            />
          ))}
        </Menu>
      )}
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
  view: StageView;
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
        <span className="sbh-meta" data-time={(state.status === 'connected' && !state.reconnecting) || undefined}>
          <CallStatus state={state} />
        </span>
        {state.status === 'connected' && <SignalIndicator />}
      </div>
      {!!view.featured.length && <StageSwitcher view={view} />}
      {state.status !== 'failed' && (
        <div className="sbh-header-end">
          <WindowButtons fullscreen={fullscreen} onToggleFullscreen={onToggleFullscreen} />
        </div>
      )}
    </header>
  );
}
