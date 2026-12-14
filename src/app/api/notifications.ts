import type { SlickBridge } from '../bridge.ts';
import type { SlackMessage } from '../slack/messages.ts';
import type { ReduxAPI } from '../slack/redux.ts';
import type { hookExport } from '../slack/webpack.ts';
import { createSoundHook } from './notificationSounds.ts';

export const NOTIFICATION_THUNKS = [
  'showNotification',
  'showSavedItemNotification',
  'showApprovalItemNotification',
  'showHuddleNotification',
  'showHuddleRecommendNotification',
  'showHuddleRequestEntryResultNotification',
  'showHuddleMissedNotification',
  'showJustInTimeCalendarNotification',
  'showActivitiesSummaryNotification',
  'showSeasonalJanuaryDelightWebPushNotification',
  'showOnboardingTasksReminderNotification',
  'showPrejoinDmWelcomePartyWebPushNotification',
  'showDesktopNotificationForUnjoinedChannelMention',
  'showDesktopNotificationForSlackSystemAlert',
  'playHuddleInviteSound',
  'playHuddleNewRequesterSound',
] as const;

export type NotificationContext = {
  readonly name: (typeof NOTIFICATION_THUNKS)[number];
  readonly originalMessage?: SlackMessage;
  readonly message?: SlackMessage;
  readonly senderId?: string;
  readonly channelId?: string;
  readonly teamId?: string;
  readonly isCall: boolean;
  /** Slack's own argument to the thunk, for shapes the fields above don't cover. Never mutate it. */
  readonly payload?: unknown;
};

/** Changes to the banner Slack builds for one alert. */
export type NotificationPresentation = {
  title?: string;
  body?: string;
  /** Drop the sender's name and photo, the conversation name and image previews. */
  anonymous?: boolean;
  /** Skip Slack's alert sound. */
  silent?: boolean;
};

type Filter = (context: NotificationContext) => boolean;
type Transform = (context: NotificationContext) => SlackMessage | undefined;
type Presenter = (context: NotificationContext) => NotificationPresentation | undefined;
type Options = Record<string, unknown>;

export type NotificationHost = {
  bridge: Pick<SlickBridge, 'loader' | 'onNotify'> | null;
  global: { Notification?: unknown };
  hookExport: typeof hookExport;
  getState?: () => any;
};

type Pending = {
  ts: string;
  tag: string;
  channel?: string;
  // Saved-item reminders carry the item id instead of the message ts, so they match on channel alone.
  loose: boolean;
  presentation: NotificationPresentation;
  expires: number;
};

// Slack waits up to 5 s for models before it builds the banner.
const PENDING_MS = 30_000;
const MAX_PENDING = 64;

function id(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && !!value);
}

// Reminders carry only the saved item; Slack reads the message from its store.
function savedMessage(payload: any, state: any): SlackMessage | undefined {
  const item = payload?.savedItem;
  if (item?.itemType !== 'message' || typeof item.itemId !== 'string' || typeof item.ts !== 'string') return;
  const message = state?.messages?.[item.itemId]?.[item.ts];
  return message && typeof message === 'object' ? { channel: item.itemId, ...message } : undefined;
}

function context(name: NotificationContext['name'], payload: any, state?: () => any): NotificationContext {
  const message: SlackMessage | undefined =
    payload?.message && typeof payload.message === 'object'
      ? payload.message
      : name === 'showSavedItemNotification' && state
        ? savedMessage(payload, state())
        : undefined;
  return {
    name,
    originalMessage: message,
    message,
    senderId: id(message?.user, message?.bot_id, message?.bot_profile?.id),
    channelId: id(
      message?.channel,
      payload?.modelObject?.id,
      payload?.channelId,
      payload?.channel_id,
      payload?.channel?.id,
      payload?.channel,
    ),
    teamId: id(payload?.teamId, payload?.team_id, payload?.team?.id, payload?.team, message?.team),
    isCall: !!payload?.options?.is_call_notification,
    payload,
  };
}

function merge(current: NotificationPresentation | undefined, next: NotificationPresentation) {
  return {
    ...current,
    ...next,
    anonymous: !!(current?.anonymous || next.anonymous),
    silent: !!(current?.silent || next.silent),
  };
}

/** Rewrites the options Slack sends to the desktop app's `notice.notify`. */
export function presentDesktop(options: Options, presentation: NotificationPresentation): Options {
  const next = { ...options };
  if (presentation.title !== undefined) next.title = presentation.title;
  if (presentation.body !== undefined) next.content = next.body = presentation.body;
  if (presentation.anonymous) {
    next.subtitle = next.authorName = next.channelName = next.groupTitle = '';
    delete next.avatarImage;
    delete next.imageUri;
  }
  if (presentation.silent) {
    next.silent = true;
    // 'none' also stops the desktop app playing the sound natively.
    next.sound = 'none';
  }
  return next;
}

/** Rewrites the arguments Slack passes to the browser's `Notification`. */
export function presentBrowser(
  title: unknown,
  options: Options | undefined,
  presentation: NotificationPresentation,
): [unknown, Options] {
  const next = { ...options };
  if (presentation.body !== undefined) next.body = presentation.body;
  if (presentation.silent) next.silent = true;
  return [presentation.title ?? title, next];
}

const suppressed = () => Promise.resolve();

export function setupNotifications(patchThunk: ReduxAPI['patchThunk'], host: NotificationHost) {
  const filters = new Set<Filter>();
  const transforms = new Set<Transform>();
  const presenters = new Set<Presenter>();
  const removeThunks: (() => void)[] = [];
  const removeSinks: (() => void)[] = [];
  const silenced = new WeakSet<object>();
  let pending: Pending[] = [];

  const desktop = host.bridge?.loader === 'electron';
  const canRewrite = desktop
    ? typeof host.bridge?.onNotify === 'function'
    : typeof host.global.Notification === 'function';

  function track(ctx: NotificationContext, message: SlackMessage | undefined, presentation: NotificationPresentation) {
    const ts = id(message?.ts);
    if (!ts) return;
    const now = Date.now();
    pending = pending.filter((entry) => entry.expires > now).slice(1 - MAX_PENDING);
    pending.push({
      ts,
      tag: 'tag_' + (id(message?.id) ?? ts),
      channel: ctx.channelId,
      loose: ctx.name !== 'showNotification',
      presentation,
      expires: now + PENDING_MS,
    });
  }

  function take(match: (entry: Pending) => boolean) {
    const now = Date.now();
    pending = pending.filter((entry) => entry.expires > now);
    const index = pending.findIndex(match);
    return index < 0 ? undefined : pending.splice(index, 1)[0].presentation;
  }

  function rewriteDesktop(options: Options) {
    const channel = id(options?.channel);
    const saved = id(options?.launchUri)?.startsWith('slack://saved-for-later');
    const presentation =
      take(
        (entry) =>
          (entry.ts === options?.msg || (entry.loose && options?.msg === entry.channel + '-' + entry.ts)) &&
          (!entry.channel || !channel || entry.channel === channel),
      ) ?? (saved ? take((entry) => entry.loose && !!channel && entry.channel === channel) : undefined);
    return presentation ? presentDesktop(options, presentation) : options;
  }

  function installSinks() {
    removeSinks.push(
      host.hookExport(
        'canPlaySound',
        (original) =>
          function (this: unknown, state: unknown, options: any, ...rest: unknown[]) {
            if (options?.message && silenced.has(options.message)) return Promise.resolve(false);
            return original.call(this, state, options, ...rest);
          },
      ),
    );
    if (!canRewrite) return;
    if (desktop) {
      removeSinks.push(
        host.bridge!.onNotify!((options) => {
          try {
            return rewriteDesktop(options);
          } catch (error) {
            console.error('[slick] notification rewrite threw', error);
            return null;
          }
        }),
      );
      return;
    }
    const global = host.global;
    const Original = global.Notification as new (title: unknown, options?: Options) => object;
    const Patched: typeof Original = new Proxy(Original, {
      construct(target, args, newTarget): object {
        const [title, options] = args as [unknown, Options | undefined];
        const tag = options?.tag;
        const presentation =
          typeof tag === 'string'
            ? take(
                (entry) =>
                  entry.tag === tag || (entry.loose && tag.startsWith(`saved-for-later_${entry.channel}-${entry.ts}_`)),
              )
            : undefined;
        const next = presentation ? presentBrowser(title, options, presentation) : args;
        return Reflect.construct(target, next, newTarget === Patched ? target : newTarget);
      },
    });
    global.Notification = Patched;
    removeSinks.push(() => {
      if (global.Notification === Patched) global.Notification = Original;
    });
  }

  function installThunks() {
    for (const name of NOTIFICATION_THUNKS) {
      removeThunks.push(
        patchThunk(
          name,
          (original) =>
            function (this: unknown, ...args: any[]) {
              let ctx = context(name, args[0], host.getState);
              let presentation: NotificationPresentation | undefined;
              try {
                for (const filter of filters) if (!filter(ctx)) return suppressed;
                if (ctx.message) {
                  for (const transform of transforms) {
                    const message = transform(ctx);
                    if (message && message !== ctx.message) ctx = { ...ctx, message };
                  }
                }
                for (const present of presenters) {
                  const next = present(ctx);
                  if (next) presentation = merge(presentation, next);
                }
              } catch (error) {
                // Never fall through to an unredacted notification on a failed hook.
                console.error('[slick] notification hook threw', error);
                return suppressed;
              }
              let message = ctx.message;
              if (presentation?.silent && message) {
                // A private copy, so only this alert's sound check sees the mark.
                message = { ...message };
                silenced.add(message);
              }
              // Adding a message Slack didn't pass would make it play a sound it otherwise skips.
              if (message !== ctx.originalMessage && args[0]?.message) args[0] = { ...args[0], message };
              if (presentation) track(ctx, message, presentation);
              return original.apply(this, args);
            },
        ),
      );
    }
  }

  function register<T>(set: Set<T>, sinks = false) {
    return (handler: T) => {
      if (!removeThunks.length) installThunks();
      if (sinks && !set.size) installSinks();
      set.add(handler);
      return () => {
        if (!set.delete(handler)) return;
        if (sinks && !set.size) {
          for (const dispose of removeSinks.splice(0)) dispose();
          pending = [];
        }
        if (filters.size || transforms.size || presenters.size) return;
        for (const dispose of removeThunks.splice(0)) dispose();
      };
    };
  }

  return {
    filter: register(filters),
    transform: register(transforms),
    present: register(presenters, true),
    /** Whether `present` can change the banner's title, text and sender here; `silent` works regardless. */
    canRewrite,
    sound: createSoundHook(),
  };
}
