export type HoldKey = 'shift' | 'alt' | 'control' | 'meta';

export type ModifierEvent = Pick<KeyboardEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;

export const HELD_CLASS = 'slick-hold-for-actions-held';

export const KEY_NAMES: Record<HoldKey, string> = {
  shift: 'Shift',
  alt: 'Alt',
  control: 'Control',
  meta: 'Meta',
};

const THREAD_SCOPE =
  ':is(.p-threads_flexpane, .p-threads_view, [data-qa="threads_flexpane"], [data-qa="threads_view"])';

const TOOLBAR =
  ':is(.c-message_actions__container, .c-message_actions__group[data-qa="message-actions"]):not(:has([aria-expanded="true"]))';

export function resolveHoldKey(value: unknown): HoldKey {
  return value === 'alt' || value === 'control' || value === 'meta' ? value : 'shift';
}

export function isKeyHeld(event: ModifierEvent, key: HoldKey): boolean {
  switch (key) {
    case 'alt':
      return event.altKey;
    case 'control':
      return event.ctrlKey;
    case 'meta':
      return event.metaKey;
    default:
      return event.shiftKey;
  }
}

export function buildCss(threadsOnly: boolean): string {
  const scope = threadsOnly ? `${THREAD_SCOPE} ` : '';
  const target = `html:not(.${HELD_CLASS}):not(:has(.p-message_actions_menu)) ${scope}${TOOLBAR}`;
  return `
${target} {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
${target} :is(.c-message_actions__group, .c-message_actions__overflow_item, .c-message_actions__button) {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;
}
