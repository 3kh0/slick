import { useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { useControlTip } from './useControlTip.ts';

export function PeerMuteButton({
  attendeeId,
  name,
  className,
}: {
  attendeeId: string;
  name: string;
  className: string;
}) {
  const { call } = useHuddleUi();
  const [requested, setRequested] = React.useState(false);
  React.useEffect(() => {
    if (!requested) return;
    const timer = setTimeout(() => setRequested(false), 10000);
    return () => clearTimeout(timer);
  }, [requested]);
  const label = requested ? 'Mute requested' : 'Mute ' + name;
  return (
    <button
      type="button"
      className={className}
      disabled={requested}
      aria-label={label}
      {...useControlTip(label)}
      onClick={() => {
        call.requestMute(attendeeId);
        setRequested(true);
      }}
    >
      <Icon name={requested ? 'mic-off' : 'mic'} size={16} />
    </button>
  );
}
