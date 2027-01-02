import type { SlickAPI } from '$slick';
import { comboFromEvent, formatCombo } from '../shared/shortcut.ts';

export function ShortcutField({
  shortcut,
  title,
  recording,
  setRecording,
  onChange,
  conflict,
  mac,
  Tooltip,
  className,
  allowEnter = false,
  read = comboFromEvent,
}: {
  shortcut?: string;
  title: string;
  recording: boolean;
  setRecording: (recording: boolean) => void;
  onChange: (combo: string | null) => void;
  conflict: (combo: string, event: KeyboardEvent) => string | undefined;
  mac: boolean;
  Tooltip: SlickAPI['elements']['Tooltip'];
  className: string;
  allowEnter?: boolean;
  read?: (event: KeyboardEvent, allowEnter: boolean) => string | null;
}) {
  const [hint, setHint] = React.useState<string | null>(null);
  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (recording) ref.current?.focus();
  }, [recording]);
  const stop = () => {
    setRecording(false);
    setHint(null);
  };
  if (!shortcut && !recording) return null;
  return (
    <Tooltip tip={hint ?? (recording ? 'Esc cancels · Backspace clears' : title)} position="top">
      <button
        ref={ref}
        type="button"
        data-slick-shortcut-recorder=""
        className={className}
        data-recording={recording}
        aria-label={recording ? 'Press a shortcut' : `Shortcut ${formatCombo(shortcut!, mac)}. Press to change`}
        onClick={() => setRecording(true)}
        onBlur={stop}
        onKeyDown={(event) => {
          if (!recording) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') return stop();
          if (event.key === 'Backspace' || event.key === 'Delete') {
            onChange(null);
            return stop();
          }
          const combo = read(event.nativeEvent, allowEnter);
          if (!combo) {
            if (!['Control', 'Alt', 'Shift', 'Meta'].includes(event.key))
              setHint(`Hold ${mac ? '⌃, ⌥ or ⌘' : 'Ctrl, Alt or Win'} with a key`);
            return;
          }
          const problem = conflict(combo, event.nativeEvent);
          if (problem) return setHint(problem);
          onChange(combo);
          stop();
        }}
      >
        {recording ? 'Press keys…' : <kbd>{formatCombo(shortcut!, mac)}</kbd>}
      </button>
    </Tooltip>
  );
}
