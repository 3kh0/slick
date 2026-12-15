// Stops Slack from ending your huddle when you are removed from its channel.
// On removal Slack logs "You left channel X" (channel_left / group_left RTM events) and then calls
// the stopHuddle thunk. The maybeEnd* thunks are guarded too, for the other paths that end a huddle.

import { SlickPlugin, type RtmEvent } from '$slick';
import * as meta from './meta.ts';

const WINDOW_MS = 5000;

export default class HuddlePersist extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'rtm'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['reopenWindow', 'logActivity'];

  /** when we last lost a channel (ms epoch) */
  private lostAt = 0;
  /** channel snapshots taken just before removal, served so the huddle window stays put */
  private readonly keptChannels = new Map<string, unknown>();
  private reopenTimer: ReturnType<typeof setTimeout> | undefined;

  start() {
    const { redux, rtm } = this.api;

    redux.patchSlice<any>(
      'channels',
      (id, entry) => entry ?? this.keptChannels.get(id),
      () => this.keptChannels.keys(),
    );

    const onLeft = (event: RtmEvent) => {
      this.lostAt = Date.now();
      this.debug('lost channel', event?.channel);
      this.keepChannel(event?.channel);
      if (this.config.reopenWindow) this.scheduleReopen(event?.channel);
    };
    rtm.on('channel_left', onLeft);
    rtm.on('group_left', onLeft);

    for (const name of [
      'stopHuddle',
      'maybeEndHuddle',
      'maybeEndLastActiveHuddleByChannelId',
      'maybeEndHuddleByChannelAndCallId',
    ]) {
      redux.patchThunk(
        name,
        (original: (...args: unknown[]) => unknown) =>
          (...args: unknown[]) =>
            this.guard(name, () => original(...args)),
      );
    }
  }

  stop() {
    clearTimeout(this.reopenTimer);
    this.reopenTimer = undefined;
    this.keptChannels.clear();
  }

  private keepChannel(channelId: unknown) {
    if (typeof channelId !== 'string' || this.keptChannels.has(channelId)) return;
    const snapshot = this.api.redux.getRawState()?.channels?.[channelId];
    if (!snapshot) return;
    this.keptChannels.set(channelId, snapshot);
    this.api.redux.refresh();
    this.debug('keeping channel in state', channelId);
  }

  /** Blocking the end keeps the call alive, but Slack closes the huddle window; reopen it once things settle. */
  private scheduleReopen(channelId: unknown) {
    if (typeof channelId !== 'string') return;
    clearTimeout(this.reopenTimer);
    this.reopenTimer = setTimeout(() => {
      this.api.redux
        .dispatchThunk('openHuddleWindow', { channelId, isAutoPopped: false })
        .then(() => this.debug('reopened huddle window', channelId))
        .catch((e: unknown) => this.debug('reopen failed', e));
    }, 1500);
  }

  /** A no-op thunk if we just lost a channel, else the real thunk. */
  private guard(name: string, real: () => unknown): unknown {
    if (name === 'stopHuddle' && Date.now() - this.lostAt >= WINDOW_MS) {
      this.keptChannels.clear();
      this.api.redux.refresh();
    }
    if (Date.now() - this.lostAt < WINDOW_MS) {
      this.debug(`blocked ${name} after channel removal`);
      return () => undefined;
    }
    return real();
  }

  private debug(msg: string, extra?: unknown) {
    if (this.config.logActivity) this.log(msg, extra ?? '');
  }
}
