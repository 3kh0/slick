// The pieces of the camera menu, shared with the pre-join popover: a live preview
// of your video, the background tiles and the effect picker.

import { BACKGROUND_PRESETS, SLACK_BACKGROUND_PRESETS } from '../media/backgroundPresets.ts';
import { BackgroundUnavailable, backgroundSupportHere } from '../media/backgrounds.ts';
import { startVideoPipeline, type VideoPipeline } from '../media/shaderVideo.ts';
import {
  backgroundApplies,
  MAX_BACKGROUND_IMAGES,
  planKey,
  type BackgroundImage,
  type EffectChoice,
  type VideoPlan,
} from '../media/videoEffects.ts';
import { Dropdown } from './Dropdown.tsx';
import { Icon } from './icons.tsx';

// Small: the preview is a thumbnail, and the call isn't using this camera.
const PREVIEW_CONSTRAINTS: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 360 } };

/**
 * Your video as it would be sent, for a preview: `live` when the call is already
 * sending it, otherwise a local pipeline that's stopped when `plan` goes null.
 */
export function usePreviewStream(plan: VideoPlan | null, live: MediaStream | null) {
  const [stream, setStream] = React.useState<MediaStream | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const pipeline = React.useRef<{ running: VideoPipeline | null; busy: Promise<void> }>({
    running: null,
    busy: Promise.resolve(),
  });
  const wanted = live ? null : plan;
  const key = wanted && planKey(wanted);

  React.useEffect(() => {
    const state = pipeline.current;
    if (!wanted) {
      state.running?.stop();
      state.running = null;
      setStream(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let installed = false;
    const apply = async () => {
      if (signal.aborted) return;
      try {
        if (state.running && (await state.running.update(wanted))) {
          if (!signal.aborted) setError(null);
          return;
        }
        if (signal.aborted) return;
        const next = await startVideoPipeline(wanted, PREVIEW_CONSTRAINTS, signal);
        if (signal.aborted) return next.stop();
        state.running?.stop();
        state.running = next;
        installed = true;
        setStream(next.stream);
        setError(null);
      } catch (problem) {
        if (!signal.aborted) setError(problem as Error);
      }
    };
    state.busy = state.busy.then(apply);
    return () => {
      if (!installed) controller.abort();
    };
  }, [key]);

  React.useEffect(() => {
    const state = pipeline.current;
    return () => {
      state.running?.stop();
      state.running = null;
    };
  }, []);

  return { stream: live ?? stream, error: live ? null : error };
}

export function PreviewVideo({
  stream,
  mirrored,
  className,
}: {
  stream: MediaStream | null;
  mirrored: boolean;
  className: string;
}) {
  const ref = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <video
      ref={ref}
      className={className}
      style={{ transform: mirrored ? 'scaleX(-1)' : 'none' }}
      autoPlay
      muted
      playsInline
    />
  );
}

/** Why the background tiles can't be used at all, or '' when they can. */
export function backgroundBlocker(effect: EffectChoice | null): string {
  if (!backgroundApplies(effect)) return 'Not used by this effect';
  const here = backgroundSupportHere();
  return here.supported ? '' : here.reason;
}

/** Why the chosen background didn't load, or ''; the tiles stay usable so you can pick another. */
export function backgroundFailure(previewError: Error | null): string {
  return previewError instanceof BackgroundUnavailable ? previewError.message : '';
}

interface BackgroundTilesProps {
  images: readonly BackgroundImage[];
  note: string;
  selected: string;
  disabled: boolean;
  onMore?: () => void;
  onChoose: (background: string) => void;
  onAdd: (file: File) => void;
  onRemove: (id: string) => void;
}

export function BackgroundTiles({
  images,
  note,
  selected,
  disabled,
  onMore,
  onChoose,
  onAdd,
  onRemove,
}: BackgroundTilesProps) {
  const file = React.useRef<HTMLInputElement>(null);
  const [hovered, setHovered] = React.useState<string | null>(null);
  const [focused, setFocused] = React.useState<string | null>(null);
  const presets = onMore ? SLACK_BACKGROUND_PRESETS : BACKGROUND_PRESETS;
  const preset = BACKGROUND_PRESETS.find(({ id }) => id === (hovered ?? focused ?? selected));
  const caption = note || preset?.label;
  const tile = (id: string, label: string, content: React.ReactNode, className = '') => (
    <button
      key={id}
      type="button"
      role="menuitemradio"
      aria-checked={selected === id}
      aria-label={label}
      title={label}
      className={`sbh-bg-tile ${className}`}
      tabIndex={0}
      disabled={disabled}
      onMouseEnter={() => setHovered(id)}
      onMouseLeave={() => setHovered(null)}
      onFocus={() => setFocused(id)}
      onBlur={() => setFocused(null)}
      onClick={() => selected !== id && onChoose(id)}
    >
      {content}
    </button>
  );
  return (
    <>
      <div className="sbh-menu-section-label">
        <span>Background</span>
        {caption && <span className="sbh-menu-section-note">{caption}</span>}
      </div>
      <div className="sbh-bg-tiles" role="group" aria-label="Background" aria-disabled={disabled}>
        {tile('none', 'No background', 'None', 'sbh-bg-tile--none')}
        {tile('blur', 'Blur background', 'Blur', 'sbh-bg-tile--blur')}
        {presets.map(({ id, label, url }) =>
          tile(
            id,
            label,
            <img
              src={url}
              alt=""
              draggable={false}
              decoding="async"
              crossOrigin="anonymous"
              referrerPolicy="no-referrer"
            />,
          ),
        )}
        {onMore && (
          <button
            type="button"
            role="menuitem"
            aria-haspopup="dialog"
            aria-label="More backgrounds"
            title="More backgrounds"
            className="sbh-bg-tile"
            disabled={disabled}
            onClick={onMore}
          >
            <Icon name="ellipsis" size={20} />
          </button>
        )}
        {images.map((image, index) => (
          <span key={image.id} className="sbh-bg-image">
            {tile(image.id, `Background image ${index + 1}`, <img src={image.url} alt="" draggable={false} />)}
            <button
              type="button"
              className="sbh-bg-remove"
              tabIndex={0}
              aria-label={`Remove background image ${index + 1}`}
              title="Remove"
              onClick={() => onRemove(image.id)}
            >
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
        {!onMore && images.length < MAX_BACKGROUND_IMAGES && (
          <>
            <button
              type="button"
              role="menuitem"
              className="sbh-bg-tile sbh-bg-tile--add"
              aria-label="Add a background image"
              title="Add an image"
              tabIndex={0}
              disabled={disabled}
              onClick={() => file.current?.click()}
            >
              <Icon name="plus" size={16} />
              Add image
            </button>
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const picked = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (picked) onAdd(picked);
              }}
            />
          </>
        )}
      </div>
    </>
  );
}

interface EffectPickerProps {
  choices: EffectChoice[];
  selected: string | null;
  disabled?: boolean;
  onChoose: (effectId: string | null) => void;
  /** "Edit effects…" at the bottom of the list, when given. */
  onEdit?: () => void;
}

const NO_EFFECT = '';

/** The current effect, and a dropdown of the others: plain names, "camera" on the ones that read it. */
export function EffectPicker({ choices, selected, disabled, onChoose, onEdit }: EffectPickerProps) {
  return (
    <Dropdown
      label="Effect"
      tabbable
      options={[
        { value: NO_EFFECT, label: 'None' },
        ...choices.map((choice) => ({
          value: choice.id,
          label: choice.name,
          tag: choice.camera ? 'camera' : undefined,
        })),
      ]}
      selected={selected ?? NO_EFFECT}
      placeholder="None"
      disabled={disabled}
      onChoose={(value) => onChoose(value || null)}
      action={onEdit && { label: 'Edit effects…', icon: 'pencil', onSelect: onEdit }}
    />
  );
}
