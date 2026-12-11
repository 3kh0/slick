import { captionLines, type CaptionLine } from '../captions.ts';
import { memberDisplayName } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';

const VISIBLE_LINES = 3;
const LINE_LIFETIME_MS = 8000;

function CaptionLineView({ line }: { line: CaptionLine }) {
  const { useMember } = useHuddleUi();
  const member = useMember(line.userId);
  return (
    <p className="sbh-cc-line">
      <strong>{member ? memberDisplayName(member) : 'Someone'}</strong> {line.text}
    </p>
  );
}

/** The last few things people said, above the controls while your captions are on. */
export function Captions() {
  const state = useCallState();
  const [now, setNow] = React.useState(() => Date.now());
  const lines = captionLines(state.captions)
    .filter((line) => now - line.updatedAt < LINE_LIFETIME_MS)
    .slice(-VISIBLE_LINES);
  const nextExpiry = lines.length ? Math.min(...lines.map((line) => line.updatedAt)) + LINE_LIFETIME_MS : 0;

  React.useEffect(() => setNow(Date.now()), [state.captions]);
  React.useEffect(() => {
    if (!nextExpiry) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, nextExpiry - Date.now()));
    return () => clearTimeout(timer);
  }, [nextExpiry]);

  return (
    <div className="sbh-cc" role="region" aria-label="Captions">
      {lines.length === 0 && <p className="sbh-cc-line sbh-cc-waiting">Captions are on.</p>}
      {lines.map((line) => (
        <CaptionLineView key={line.key} line={line} />
      ))}
    </div>
  );
}
