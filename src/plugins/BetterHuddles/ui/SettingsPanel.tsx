// Audio devices and video effects, alongside the call stage.

import { buttonKeys, toolbarButtons } from '../meta.ts';
import { useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { ShaderEditor } from './ShaderEditor.tsx';
import { AudioSettings } from './AudioSettings.tsx';

interface SettingsPanelProps {
  hidden: boolean;
  onClose: () => void;
  onControlError: (prefix: string, error: unknown) => void;
}

export function SettingsPanel({ hidden, onClose, onControlError }: SettingsPanelProps) {
  const {
    useParticipantSide,
    setParticipantSide,
    useHideNonVideo,
    setHideNonVideo,
    useShowTalking,
    setShowTalking,
    useTalkHold,
    setTalkHold,
  } = useHuddleUi();
  const { useToolbar, setToolbarOption } = useHuddleUi();
  const { compactControls, autoHideControls, pinned } = useToolbar();
  const participantSide = useParticipantSide();
  const hideNonVideo = useHideNonVideo();
  const showTalking = useShowTalking();
  const talkHold = useTalkHold();
  return (
    <aside
      className="sbh-settings"
      hidden={hidden}
      aria-label="Huddle settings"
      // Keys typed here (shader code) mustn't reach Slack's own keyboard shortcuts.
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="sbh-settings-row">
        <h2>Huddle settings</h2>
        <button type="button" className="sbh-icon-button" onClick={onClose} aria-label="Close settings" title="Close">
          <Icon name="x" size={16} />
        </button>
      </div>
      <label className="sbh-settings-section">
        <span>Participants beside screen shares</span>
        <select
          className="sbh-select"
          value={participantSide}
          onChange={(event) => setParticipantSide(event.target.value as 'left' | 'right')}
        >
          <option value="left">Left</option>
          <option value="right">Right</option>
        </select>
      </label>
      <label className="sbh-settings-section">
        <span>
          <input
            type="checkbox"
            checked={hideNonVideo}
            onChange={(event) => setHideNonVideo(event.currentTarget.checked)}
          />{' '}
          Hide non-video participants
        </span>
        <span className="sbh-hint">Raised hands and screen shares stay visible.</span>
      </label>
      {hideNonVideo && (
        <label className="sbh-settings-section">
          <span>
            <input
              type="checkbox"
              checked={showTalking}
              onChange={(event) => setShowTalking(event.currentTarget.checked)}
            />{' '}
            Show talking participants
          </span>
          <span className="sbh-hint">Camera-off participants stay visible while they talk.</span>
        </label>
      )}
      {hideNonVideo && showTalking && (
        <label className="sbh-settings-section">
          <span>Keep talking participants for (seconds)</span>
          <input
            className="sbh-select"
            type="number"
            min={0}
            max={60}
            value={talkHold}
            onChange={(event) => setTalkHold(Number(event.currentTarget.value))}
          />
          <span className="sbh-hint">
            How long someone stays visible after they stop talking. 0 hides them immediately.
          </span>
        </label>
      )}
      <label className="sbh-settings-section">
        <span>
          <input
            type="checkbox"
            checked={compactControls}
            onChange={(event) => setToolbarOption('compactControls', event.currentTarget.checked)}
          />{' '}
          Compact controls
        </span>
      </label>
      {compactControls && (
        <div className="sbh-settings-section">
          <strong>Show on toolbar</strong>
          <span className="sbh-hint">Unchecked buttons move to More options. Leave stays on the toolbar.</span>
          <div className="sbh-toolbar-options">
            {buttonKeys.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={pinned.includes(key)}
                  onChange={(event) => setToolbarOption(key, event.currentTarget.checked)}
                />{' '}
                {toolbarButtons[key].label}
              </label>
            ))}
          </div>
        </div>
      )}
      <label className="sbh-settings-section">
        <span>
          <input
            type="checkbox"
            checked={autoHideControls}
            onChange={(event) => setToolbarOption('autoHideControls', event.currentTarget.checked)}
          />{' '}
          Auto-hide controls after three seconds
        </span>
        <span className="sbh-hint">Move the pointer or press a key to bring them back.</span>
      </label>
      <AudioSettings onControlError={onControlError} />
      <h3>Video effect</h3>
      <ShaderEditor onControlError={onControlError} />
    </aside>
  );
}
