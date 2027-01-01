import { SlickPlugin } from '$slick';
import { broadcastWarningKey, guardBroadcast, overrideId, restrictedAccess, restrictionKey } from './access.ts';
import * as meta from './meta.ts';

type RoadblockProps = { channelId?: string; roadblockMessage?: React.ReactNode; allowWrap?: boolean };

const STORAGE_PREFIX = 'post-anyway-v2:';

export default class RestrictedChannelWarning extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements', 'modal', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private ignored = new Map<string, string>();

  start() {
    if (this.config.rememberPostAnyway) {
      void this.api.storage.entries<string>(STORAGE_PREFIX).then((saved) => {
        if (this.api.signal.aborted) return;
        for (const [id, key] of saved) if (!this.ignored.has(id) && typeof key === 'string') this.ignored.set(id, key);
        this.api.redux.refresh();
      });
    }

    this.api.redux.patchState((state) => {
      const access = (id: string) => this.access(id, state, state.bootData?.user_id);
      return {
        ...state,
        readOnlyChannels: state.readOnlyChannels
          ? this.api.redux.mapEntries<{ isReadOnly?: boolean }>(state.readOnlyChannels, (id, entry) => {
              const next = access(id);
              return next ? { ...entry, isReadOnly: next.readOnly } : entry;
            })
          : state.readOnlyChannels,
        threadOnlyChannels: state.threadOnlyChannels
          ? this.api.redux.mapEntries<{ isThreadOnly?: boolean }>(state.threadOnlyChannels, (id, entry) => {
              const next = access(id);
              return next ? { ...entry, isThreadOnly: next.threadOnly } : entry;
            })
          : state.threadOnlyChannels,
      };
    });

    this.api.patchComponent<RoadblockProps>('MessageInputRoadblock', (Original) => (props) => {
      const { channelId } = props;
      if (!channelId || !this.access(channelId)) return <Original {...props} />;
      const { Button } = this.api.elements;
      return (
        <Original
          {...props}
          allowWrap
          roadblockMessage={
            <span className="slick-restricted-channel">
              <span>{props.roadblockMessage}</span>
              <Button type="outline" size="small" onClick={() => this.ignore(channelId)}>
                Post anyway
              </Button>
            </span>
          }
        />
      );
    });
    this.api.setStyle(`
      .slick-restricted-channel {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 4px 8px;
      }
    `);

    this.api.redux.patchThunk(
      'prepareAndSendMessage',
      guardBroadcast(
        (id) => {
          const state = this.api.redux.getRawState();
          return broadcastWarningKey(state?.channels?.[id], state?.bootData?.user_id, this.nativeAccess(id, state));
        },
        () =>
          this.api.modal.confirm({
            title: 'Send this reply to the channel?',
            body: 'Posting in this channel is restricted. This reply will appear in both the thread and the channel.',
            confirmText: 'Send to channel',
            cancelText: 'Keep editing',
          }),
        this.api.signal,
      ),
    );
  }

  private nativeAccess(id: string, state = this.api.redux.getRawState()) {
    return {
      readOnly: !!state?.readOnlyChannels?.[id]?.isReadOnly,
      threadOnly: !!state?.threadOnlyChannels?.[id]?.isThreadOnly,
    };
  }

  private access(id: string, state = this.api.redux.getRawState(), userId = state?.bootData?.user_id) {
    return restrictedAccess(
      state?.channels?.[id],
      userId,
      this.nativeAccess(id, state),
      userId ? this.ignored.get(STORAGE_PREFIX + overrideId(id, userId)) : undefined,
    );
  }

  private ignore(id: string) {
    const state = this.api.redux.getRawState();
    const userId = state?.bootData?.user_id;
    if (!userId || !this.access(id, state, userId)) return;
    const key = STORAGE_PREFIX + overrideId(id, userId);
    const value = restrictionKey(state?.channels?.[id], userId);
    this.ignored.set(key, value);
    this.api.redux.refresh();
    if (this.config.rememberPostAnyway) {
      void this.api.storage.set(key, value).then((saved) => saved || this.log('Could not save Post anyway override'));
    }
  }
}
