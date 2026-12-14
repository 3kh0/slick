import { useCallState, useHuddleUi, usePreferences } from './context.ts';

type AudioKind = 'audioinput' | 'audiooutput';

export interface AudioChoice {
  deviceId: string;
  label: string;
}

/** Microphones and speakers, kept current as devices come and go, and a way to switch between them. */
export function useAudioDevices(onControlError: (prefix: string, error: unknown) => void) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const preferences = usePreferences();
  const [devices, setDevices] = React.useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    const refresh = () => {
      navigator.mediaDevices.enumerateDevices().then(
        (next) => active && setDevices(next),
        (error) => active && onControlError("Couldn't list audio devices", error),
      );
    };
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
  }, [onControlError]);

  const choose = async (kind: AudioKind, deviceId: string) => {
    setBusy(true);
    try {
      await (kind === 'audioinput' ? call.selectAudioInput(deviceId) : call.selectAudioOutput(deviceId));
    } catch (error) {
      onControlError(kind === 'audioinput' ? "Couldn't change the microphone" : "Couldn't change the speaker", error);
    } finally {
      setBusy(false);
    }
  };

  const options = (kind: AudioKind) => {
    const name = kind === 'audioinput' ? 'Microphone' : 'Speaker';
    const choices: AudioChoice[] = [
      { deviceId: 'default', label: 'System default' },
      ...devices
        .filter((device) => device.kind === kind && device.deviceId !== 'default')
        .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `${name} ${index + 1}` })),
    ];
    const saved = (kind === 'audioinput' ? preferences.audioInputId : preferences.audioOutputId) ?? 'default';
    const selected = choices.some((choice) => choice.deviceId === saved) ? saved : 'default';
    const supported = kind === 'audioinput' || 'setSinkId' in HTMLMediaElement.prototype;
    return { choices, selected, supported, disabled: busy || state.status !== 'connected' || !supported };
  };

  return { options, choose };
}

export function AudioSettings({ onControlError }: { onControlError: (prefix: string, error: unknown) => void }) {
  const { options, choose } = useAudioDevices(onControlError);

  const select = (kind: AudioKind, label: string) => {
    const { choices, selected, supported, disabled } = options(kind);
    return (
      <label className="sbh-audio-device">
        <span>{label}</span>
        <select
          className="sbh-select"
          aria-label={label}
          value={selected}
          disabled={disabled}
          onChange={(event) => void choose(kind, event.currentTarget.value)}
        >
          {choices.map((choice) => (
            <option key={choice.deviceId} value={choice.deviceId}>
              {choice.label}
            </option>
          ))}
        </select>
        {!supported && <span className="sbh-hint">This browser uses the system speaker.</span>}
      </label>
    );
  };

  return (
    <div className="sbh-audio-devices">
      {select('audioinput', 'Microphone')}
      {select('audiooutput', 'Speaker')}
    </div>
  );
}
