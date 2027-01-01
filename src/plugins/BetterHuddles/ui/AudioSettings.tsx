import { useCallState, useHuddleUi, usePreferences } from './context.ts';

export type AudioKind = 'audioinput' | 'audiooutput';

export interface AudioChoice {
  deviceId: string;
  label: string;
}

/** "System default" first, then each device of a kind; unnamed ones get a number. */
export function audioChoices(devices: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[], kind: AudioKind) {
  const name = kind === 'audioinput' ? 'Microphone' : 'Speaker';
  const choices: AudioChoice[] = [
    { deviceId: 'default', label: 'System default' },
    ...devices
      .filter((device) => device.kind === kind && device.deviceId !== 'default')
      .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `${name} ${index + 1}` })),
  ];
  return choices;
}

/** The saved device while it's still connected, otherwise the system default. */
export function selectedChoice(choices: AudioChoice[], saved: string | undefined): string {
  return saved && choices.some((choice) => choice.deviceId === saved) ? saved : 'default';
}

/** Browsers without setSinkId always play through the system speaker. */
export const canChooseDevice = (kind: AudioKind) => kind === 'audioinput' || 'setSinkId' in HTMLMediaElement.prototype;

/**
 * The devices the browser lists, kept current as they come and go. Names only
 * appear once a camera or microphone is allowed, so a new `refreshKey` reads them again.
 */
export function useMediaDevices(onControlError: (prefix: string, error: unknown) => void, refreshKey: unknown = null) {
  const [devices, setDevices] = React.useState<MediaDeviceInfo[]>([]);
  React.useEffect(() => {
    let active = true;
    const refresh = () => {
      navigator.mediaDevices.enumerateDevices().then(
        (next) => active && setDevices(next),
        (error) => active && onControlError("Couldn't list your devices", error),
      );
    };
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
  }, [onControlError, refreshKey]);
  return devices;
}

/** Microphones and speakers, kept current as devices come and go, and a way to switch between them. */
export function useAudioDevices(onControlError: (prefix: string, error: unknown) => void) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const preferences = usePreferences();
  const devices = useMediaDevices(onControlError);
  const [busy, setBusy] = React.useState(false);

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
    const choices = audioChoices(devices, kind);
    const id =
      kind === 'audioinput' ? (state.activeAudioInputId ?? preferences.audioInputId) : preferences.audioOutputId;
    const selected = selectedChoice(choices, id);
    const supported = canChooseDevice(kind);
    return { choices, selected, supported, disabled: busy || state.status === 'joining' || !supported };
  };

  return { options, choose };
}

export function AudioSettings({ onControlError }: { onControlError: (prefix: string, error: unknown) => void }) {
  const { options, choose } = useAudioDevices(onControlError);
  const { micHint } = useCallState();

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
        {kind === 'audioinput' && micHint && (
          <span className="sbh-hint" role="status">
            {micHint}{' '}
            <button
              type="button"
              className="sbh-text-button"
              disabled={disabled}
              onClick={() => void choose(kind, selected)}
            >
              Retry
            </button>
          </span>
        )}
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
