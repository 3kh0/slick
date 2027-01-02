import type { StageEntry } from '../media/stageLayout.ts';
import { useCallState } from './context.ts';
import { focusChoices } from './featured.ts';
import { FOCUS_SLOT, FocusButton, HeaderButton, MoreChoices, type FocusView } from './FocusButtons.tsx';
import { MiniStage } from './HuddleCard.tsx';

const MAX_CHOICES = 4;

// Kept for the huddle, so closing picture in picture or moving the call doesn't lose it.
let kept: { roomId: string; key: string } | undefined;

/** What you picked to see in picture in picture or the sidebar card; '' until you do. */
export function useMiniChoice() {
  const { roomId } = useCallState();
  const [, update] = React.useReducer((count: number) => count + 1, 0);
  const choose = React.useCallback(
    (key: string) => {
      kept = { roomId, key };
      update();
    },
    [roomId],
  );
  return [kept?.roomId === roomId ? kept.key : '', choose] as const;
}

interface MiniSwitchProps extends FocusView {
  choices: StageEntry[];
  /** Also offers everything shared and pinned at once. */
  strip?: boolean;
  width?: number;
}

/** Switches a small view of the call between everyone, each shared screen and each pinned person. */
export function MiniSwitch({ choices, strip = false, width = Infinity, chosen, select }: MiniSwitchProps) {
  if (!choices.length) return null;
  const buttons = strip ? 2 : 1;
  const room = Math.floor((width - 36) / FOCUS_SLOT) - buttons;
  const { visible, more } = focusChoices(choices, chosen, Math.max(1, Math.min(MAX_CHOICES, room)));
  const view = { chosen, select };
  return (
    <div className="sbh-share-switch sbh-mini-switch" role="group" aria-label="Huddle layout">
      <HeaderButton label="Show everyone" icon="grid-2x2" pressed={chosen === 'grid'} onClick={() => select('grid')} />
      {strip && (
        <HeaderButton
          label="Show everything pinned and shared"
          icon="participant-strip"
          pressed={chosen === 'shares'}
          onClick={() => select('shares')}
        />
      )}
      {visible.map((entry) => (
        <FocusButton key={entry.key} entry={entry} view={view} />
      ))}
      {more.length > 0 && <MoreChoices entries={more} view={view} />}
    </div>
  );
}

/** The small view of the call, with its switch on top. */
export function MiniCall({ source }: { source: string }) {
  const [choice, select] = useMiniChoice();
  return (
    <MiniStage source={source} chosen={choice}>
      {(choices, shown, width) => <MiniSwitch choices={choices} width={width} chosen={shown} select={select} />}
    </MiniStage>
  );
}
