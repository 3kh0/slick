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
  if (!lines.length || !height) return null;
  // Even single-word turns need at least one line of the available height.
  const visible = lines.slice(-Math.ceil(height / (fontSize * 1.4)));
  return (
    <div className="sbh-cc" style={{ fontSize, width, height }} role="region" aria-label="Captions">
      <div className="sbh-cc-lines">
        {visible.map((line) => (
          <CaptionLineView key={line.key} line={line} />
        ))}
      </div>
    </div>
  );
}
