import { SlickPlugin, type Delta } from '$slick';
import { aussieBlocks } from './emoji.ts';
import { flipOps } from './flip.ts';
import { flipImage, isFlippableImage } from './image.ts';
import { flipUploads } from './upload.ts';
import * as meta from './meta.ts';

type DeltaConstructor = new (ops?: unknown[]) => Delta;

const EMOJI_REFRESH = 30 * 60_000;

const AUSTRALIA =
  'M1.3 11.2L1.8 8.8L4.2 8L6.1 6.8L6.8 6L8.6 4.5L9.7 5.2L10.6 3.9L11.6 3.4L13.8 3.6L13.4 5.2L15.5 6.6L16.4 4L16.9 3L17.4 4.8L18.6 6.2L20.4 8.5L22.5 10.5L22.7 12.4L21.5 15.3L20.8 17.2L18.9 18L17.9 17.6L16.4 17.6L15.4 17L14.7 15.8L14.4 14.6L13.3 15.7L12.2 14.3L10.8 14L8.1 14.4L5.9 15.3L3.8 15.8L2.3 15.5L2.6 14.3L2.1 12.6Z' +
  'M18 18.9L19.9 19L19.8 20.2L18.7 20.4L18 19.3Z';

export default class Australian extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements', 'redux', 'onMessageSendDelta', 'onMessageSendBlocks'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  static readonly liveSettings = ['active', 'flipImages'];

  private listeners = new Set<() => void>();
  private emoji = new Set<string>();
  private emojiTimer: ReturnType<typeof setInterval> | undefined;

  start(): void {
    this.api.onMessageSendDelta((delta, { edit }) => {
      if (!this.config.active || edit) return delta;
      const ops = flipOps(delta.ops);
      if (!ops) return delta;
      const DeltaClass = delta.constructor as DeltaConstructor;
      return new DeltaClass(ops);
    });
    // Block Kit has emoji as their own elements, whichever composer sent them
    this.api.onMessageSendBlocks((blocks) =>
      this.config.active && this.emoji.size ? aussieBlocks(blocks, (name) => this.emoji.has(name)) : blocks,
    );
    this.api.redux.patchThunk(
      'addAndUploadPendingFile',
      flipUploads(
        (file): file is File => !!this.config.active && !!this.config.flipImages && isFlippableImage(file),
        flipImage,
      ),
    );
    this.installButton();
    void this.loadEmoji();
    this.emojiTimer = setInterval(() => void this.loadEmoji(), EMOJI_REFRESH);
  }

  stop(): void {
    clearInterval(this.emojiTimer);
    this.emojiTimer = undefined;
  }

  private async loadEmoji() {
    try {
      const res = await this.api.userAPI<{ emoji?: Record<string, string> }>(
        'emoji.list',
        {},
        { signal: this.api.signal },
      );
      if (this.api.signal.aborted) return;
      this.emoji = new Set(Object.keys(res.emoji ?? {}));
      this.log(`${this.emoji.size} custom emoji loaded`);
    } catch (error) {
      if (!this.api.signal.aborted) this.log('could not load custom emoji', error);
    }
  }

  onSettingsChange(): void {
    for (const listener of this.listeners) listener();
  }

  private installButton() {
    const { Tooltip } = this.api.elements;
    const subscribe = (listener: () => void) => {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    };
    const Toggle = () => {
      const active = React.useSyncExternalStore(subscribe, () => this.config.active === true);
      const label = active ? 'Stop sending upside down' : 'Send upside down';
      return (
        <Tooltip tip={label} position="top">
          <button
            type="button"
            className="c-button-unstyled c-icon_button c-icon_button--size_smedium c-wysiwyg_container__button c-icon_button--default slick-australian-button"
            aria-label={label}
            aria-pressed={active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void this.api.settings.set('active', !active)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d={AUSTRALIA}
                fill={active ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </Tooltip>
      );
    };
    this.api.patchComponent<{ children?: React.ReactNode }>('TextyButtonOverflow', (Original) => (props) => (
      <Original {...props}>
        {props.children}
        <Toggle />
      </Original>
    ));
    this.api.setStyle(
      `.slick-australian-button[aria-pressed="true"] { color: var(--dt_color-content-hgl-1, #1d9bd1); }
.slick-australian-button[aria-pressed="true"] svg { transform: rotate(180deg); }`,
      'button',
    );
  }
}
