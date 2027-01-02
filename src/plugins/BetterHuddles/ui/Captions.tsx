import { settings } from '../meta.ts';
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
  const { useSettings, setSetting } = useHuddleUi();
  const { captionSize: size, captionWidth } = useSettings();
  const [draft, setDraft] = React.useState<number>();
  const offset = React.useRef(0);
  const min = Math.min(settings.captionWidth.min, width);
  const clamp = (n: number) => Math.max(min, Math.min(Math.round(n), width));
  const actual = clamp(draft ?? captionWidth ?? settings.captionWidth.default);
  const reset = () => void setSetting('captionWidth', settings.captionWidth.default);
  const fontSize = size === 'Small' ? 14 : size === 'Large' ? 20 : 16;
  const { captions, captionsSince } = useCallState();
  const lines = React.useMemo(() => overlayLines(captions, captionsSince), [captions, captionsSince]);
  const viewport = React.useRef<HTMLDivElement>(null);
  const visible = lines.length > 0 && height > 0;
  React.useLayoutEffect(() => {
    const box = viewport.current;
    const text = box?.firstElementChild;
    const view = box?.ownerDocument.defaultView;
    const window = box?.closest<HTMLElement>('.sbh-window');
    if (!box || !text || !view) return;
    const observer = new view.ResizeObserver(() => {
      box.toggleAttribute('data-overflow', text.clientHeight > box.clientHeight);
      window?.style.setProperty('--sbh-caption-height', `${box.parentElement!.offsetHeight + 12}px`);
    });
    observer.observe(box);
    observer.observe(text);
    return () => {
      observer.disconnect();
      window?.style.removeProperty('--sbh-caption-height');
    };
  }, [visible]);
  if (!visible) return null;
  // Even single-word turns need at least one line of the available height.
  const recent = lines.slice(-Math.ceil(height / (fontSize * 1.4)));
  return (
    <div className="sbh-cc" style={{ fontSize, width: actual, maxHeight: height }} role="region" aria-label="Captions">
      <div
        className="sbh-cc-resize"
        role="separator"
        aria-label="Resize captions"
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={width}
        aria-valuenow={actual}
        tabIndex={0}
        title="Drag to resize captions. Double-click to reset."
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.preventDefault();
          offset.current = actual - e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) setDraft(clamp(offset.current + e.clientX));
        }}
        onPointerUp={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId) || width < settings.captionWidth.min) return;
          const next = clamp(offset.current + e.clientX);
          if (draft !== undefined || next !== actual) void setSetting('captionWidth', next);
        }}
        onLostPointerCapture={() => setDraft(undefined)}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          if (e.key === 'Home') reset();
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'End') {
            const next = e.key === 'End' ? width : actual + (e.key === 'ArrowLeft' ? -24 : 24);
            if (width >= settings.captionWidth.min) void setSetting('captionWidth', clamp(next));
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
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
