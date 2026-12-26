import { overlayLines, type CaptionLine } from '../captions.ts';
import { memberDisplayName } from './callText.ts';
import { CaptionText } from './CaptionText.tsx';
import { ProfileLink } from './ProfileLink.tsx';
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

export function Captions({ width, height }: { width: number; height: number }) {
  const size = useHuddleUi().useSettings().captionSize;
  const fontSize = size === 'Small' ? 14 : size === 'Large' ? 20 : 16;
  const { captions, captionsSince } = useCallState();
  const lines = React.useMemo(() => overlayLines(captions, captionsSince), [captions, captionsSince]);
  const viewport = React.useRef<HTMLDivElement>(null);
  const visible = lines.length > 0 && height > 0;
  React.useLayoutEffect(() => {
    const box = viewport.current;
    const text = box?.firstElementChild;
    const view = box?.ownerDocument.defaultView;
    if (!box || !text || !view) return;
    const observer = new view.ResizeObserver(() => {
      box.toggleAttribute('data-overflow', text.clientHeight > box.clientHeight);
    });
    observer.observe(box);
    observer.observe(text);
    return () => observer.disconnect();
  }, [visible]);
  if (!visible) return null;
  // Even single-word turns need at least one line of the available height.
  const recent = lines.slice(-Math.ceil(height / (fontSize * 1.4)));
  return (
    <div className="sbh-cc" style={{ fontSize, width, maxHeight: height }} role="region" aria-label="Captions">
      <div className="sbh-cc-viewport" ref={viewport}>
        <div className="sbh-cc-lines">
          {recent.map((line) => (
            <CaptionLineView key={line.key} line={line} />
          ))}
        </div>
      </div>
    </div>
  );
}
