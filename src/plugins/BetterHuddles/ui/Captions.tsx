import { overlayLines, type CaptionLine } from '../captions.ts';
import { memberDisplayName } from './callText.ts';
import { CaptionText } from './CaptionText.tsx';
import { ProfileLink } from './CaptionsPage.tsx';
import { useCallState, useHuddleUi } from './context.ts';

function CaptionLineView({ line }: { line: CaptionLine }) {
  const { useMember } = useHuddleUi();
  const member = useMember(line.userId);
  return (
    <p className="sbh-cc-line">
      <ProfileLink userId={line.userId} className="sbh-cc-name">
        {memberDisplayName(member)}
      </ProfileLink>{' '}
      <CaptionText words={line.words} />
    </p>
  );
}

/** The last few things people said, bottom left of the stage while your captions are on. */
export function Captions({ slot, onHeight }: { slot?: React.CSSProperties; onHeight: (height: number) => void }) {
  const size = useHuddleUi().useSettings().captionSize;
  const state = useCallState();
  const lines = overlayLines(state.captions, state.captionsSince);
  const ref = React.useRef<HTMLDivElement>(null);
  const visible = lines.length > 0;
  React.useLayoutEffect(() => {
    const el = ref.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view) return onHeight(0);
    const measure = () => onHeight(Math.ceil(el.getBoundingClientRect().height));
    measure();
    const observer = new view.ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, onHeight]);
  if (!visible) return null;
  return (
    <div
      ref={ref}
      className="sbh-cc"
      style={{ fontSize: size === 'Small' ? 14 : size === 'Large' ? 20 : 16, ...slot }}
      role="region"
      aria-label="Captions"
    >
      {lines.map((line) => (
        <CaptionLineView key={line.key} line={line} />
      ))}
    </div>
  );
}
