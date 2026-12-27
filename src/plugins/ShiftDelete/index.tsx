import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

type ActionDescriptor = { id?: string; 'data-qa'?: string };
type Rollup = Record<string, { timestamps?: unknown } | undefined>;
type MenuEvent = { shiftKey?: boolean };
type MenuContext = { channelId?: string; ts?: string; rollup?: Rollup };
type SelectAction = (event: MenuEvent, action: ActionDescriptor, ...rest: MenuContext[]) => unknown;
type MenuProps = MenuContext & {
  onSelectAction?: SelectAction;
  onTriggerClose?: (event?: unknown) => void;
};

const DELETE_MESSAGE = 'delete_message';

function isDeleteAction(action: ActionDescriptor | undefined): boolean {
  return action?.id === DELETE_MESSAGE || action?.['data-qa'] === DELETE_MESSAGE;
}

function rollupTimestamps(rollup: Rollup | undefined): string[] {
  if (!rollup || typeof rollup !== 'object') return [];
  return Object.values(rollup)
    .flatMap((entry) => (Array.isArray(entry?.timestamps) ? entry.timestamps : []))
    .filter((timestamp): timestamp is string => typeof timestamp === 'string' && timestamp.length > 0)
    .toSorted();
}

export default class ShiftDelete extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  start() {
    this.api.patchComponent<MenuProps>('MAMenu', (Original) => (props) => {
      const onSelectAction: SelectAction = (event, action, ...rest) => {
        const context = rest[0] ?? {};
        if (event?.shiftKey && isDeleteAction(action)) {
          const channelId = context.channelId ?? props.channelId;
          const ts = context.ts ?? props.ts;
          if (channelId && ts) {
            // Returning true skips Slack's dialog; this payload matches what its Delete button sends.
            void this.api.redux
              .dispatchThunk('animateAndDeleteMessageApi', {
                channelId,
                ts,
                deleteThread: false,
                rollupTimestamps: rollupTimestamps(context.rollup ?? props.rollup),
              })
              .catch((error) => this.log('shift delete failed', error));
            props.onTriggerClose?.(event);
            return true;
          }
        }
        return props.onSelectAction?.(event, action, ...rest);
      };
      return <Original {...props} onSelectAction={onSelectAction} />;
    });
  }
}
