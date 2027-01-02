import { nextSection } from './callNavigation.ts';

const HUDDLE_SECTIONS = '.sbh-header, .sbh-stage, .sbh-footer, .sbh-sidebar:not([inert])';
// Slack marks the parts of its window that F6 moves between with this class.
const SLACK_SECTIONS = '.enabled-managed-focus-container';
const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [contenteditable="true"], [tabindex]:not([tabindex="-1"]):not([role="separator"])';

/**
 * F6 and Shift+F6 move between the header, people, toolbar and sidebar. Inside
 * Slack (`docked`), the parts of its window that stay in view join the cycle.
 */
export function useSectionKeys(windowRef: React.RefObject<HTMLElement | null>, view: Window, docked: boolean) {
  React.useEffect(() => {
    const huddle = windowRef.current;
    if (!huddle) return;
    const { document } = view;
    const remembered = new WeakMap<Element, HTMLElement>();
    const sections = () => {
      const own = [...huddle.querySelectorAll(HUDDLE_SECTIONS)];
      if (!docked) return own;
      const covered = document.querySelector('.p-client_workspace');
      const slack = [...document.querySelectorAll(SLACK_SECTIONS)].filter(
        (section) => !covered?.contains(section) && !huddle.contains(section) && !section.contains(huddle),
      );
      return [...slack, ...own];
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      const section = sections().find((element) => element.contains(target));
      if (section) remembered.set(section, target);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F6' || event.altKey || event.metaKey) return;
      const { activeElement } = document;
      if (activeElement?.closest('dialog, [role="dialog"], .sbh-menu, [popover]')) return;
      event.preventDefault();
      event.stopPropagation();
      // Hidden controls can't take focus.
      huddle.removeAttribute('data-idle');
      const all = sections();
      const visible = (element: HTMLElement) =>
        element.isConnected && element.checkVisibility({ visibilityProperty: true });
      const target = (section: Element) => {
        const last = remembered.get(section);
        if (last && section.contains(last) && visible(last) && !last.matches(':disabled')) return last;
        return [...section.querySelectorAll<HTMLElement>(FOCUSABLE)].find(visible);
      };
      const inside = all.findIndex((section) => section.contains(activeElement));
      const from = inside === -1 && !event.shiftKey ? all.findIndex((section) => huddle.contains(section)) - 1 : inside;
      const next = nextSection(
        all.map((section) => !!target(section)),
        from,
        event.shiftKey,
      );
      if (next !== -1) target(all[next])?.focus();
    };
    document.addEventListener('focusin', onFocusIn);
    view.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      view.removeEventListener('keydown', onKeyDown, true);
    };
  }, [windowRef, view, docked]);
}
