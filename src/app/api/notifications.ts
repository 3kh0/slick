import type { SlackMessage } from '../slack/messages.ts';
import type { ReduxAPI } from '../slack/redux.ts';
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
};

type Filter = (context: NotificationContext) => boolean;
type Transform = (context: NotificationContext) => SlackMessage | undefined;
type Presenter = (context: NotificationContext) => (() => void | Promise<void>) | undefined;

function id(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && !!value);
}

function context(name: NotificationContext['name'], payload: any): NotificationContext {
  const message: SlackMessage | undefined =
    payload?.message && typeof payload.message === 'object' ? payload.message : undefined;
  return {
    name,
    originalMessage: message,
    message,
    senderId: id(message?.user, message?.bot_id, message?.bot_profile?.id),
    channelId: id(message?.channel, payload?.channelId, payload?.channel_id, payload?.channel?.id, payload?.channel),
    teamId: id(payload?.teamId, payload?.team_id, payload?.team?.id, payload?.team, message?.team),
    isCall: !!payload?.options?.is_call_notification,
  };
}

const suppressed = () => Promise.resolve();

export function setupNotifications(patchThunk: ReduxAPI['patchThunk']) {
  const filters = new Set<Filter>();
  const transforms = new Set<Transform>();
  const presenters = new Set<Presenter>();
  const remove: (() => void)[] = [];

  function install() {
    for (const name of NOTIFICATION_THUNKS) {
      remove.push(
        patchThunk(
          name,
          (original) =>
            function (this: unknown, ...args: any[]) {
              let ctx = context(name, args[0]);
              try {
                for (const filter of filters) if (!filter(ctx)) return suppressed;
                if (ctx.message) {
                  for (const transform of transforms) {
                    const message = transform(ctx);
                    if (message && message !== ctx.message) ctx = { ...ctx, message };
                  }
                }
                for (const present of presenters) {
                  const deliver = present(ctx);
                  if (deliver) return async () => deliver();
                }
              } catch (error) {
                // Never fall through to an unredacted notification on a failed hook.
                console.error('[slick] notification hook threw', error);
                return suppressed;
              }
              if (ctx.message !== ctx.originalMessage) args[0] = { ...args[0], message: ctx.message };
              return original.apply(this, args);
            },
        ),
      );
    }
  }

  function register<T>(set: Set<T>) {
    return (handler: T) => {
      if (!remove.length) install();
      set.add(handler);
      return () => {
        if (!set.delete(handler) || filters.size || transforms.size || presenters.size) return;
        for (const dispose of remove.splice(0)) dispose();
      };
    };
  }

  return {
    filter: register(filters),
    transform: register(transforms),
    present: register(presenters),
    sound: createSoundHook(),
  };
}
