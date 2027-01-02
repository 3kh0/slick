import type { SidebarPage } from './context.ts';

/**
 * Slides the sidebar in when it opens and out when it closes. Returns the page to
 * draw, which outlives `page` while it leaves. Already open when the window appears
 * means it's just there.
 */
export function useSidebarMotion(ref: React.RefObject<HTMLElement | null>, page: SidebarPage | null) {
  const open = !!page;
  const [drawn, setDrawn] = React.useState(page);
  if (page && page !== drawn) setDrawn(page);
  const wasOpen = React.useRef(open);
  const moving = React.useRef<Animation>(null);
  React.useLayoutEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    const sidebar = ref.current;
    const view = sidebar?.ownerDocument.defaultView;
    if (!sidebar || !view) return;
    const away = { transform: 'translateX(calc(100% + 12px))', opacity: 0 };
    const { transform, opacity } = view.getComputedStyle(sidebar);
    const from = moving.current ? { transform, opacity } : open ? away : { transform: 'none', opacity: 1 };
    moving.current?.cancel();
    moving.current = null;
    if (view.matchMedia('(prefers-reduced-motion: reduce)').matches) return open ? undefined : setDrawn(null);
    const animation = sidebar.animate(
      [from, open ? { transform: 'none', opacity: 1 } : away],
      open
        ? { id: 'sbh-sidebar', duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
        : { id: 'sbh-sidebar', duration: 200, easing: 'ease-out', fill: 'forwards' },
    );
    moving.current = animation;
    animation.addEventListener('finish', () => {
      moving.current = null;
      if (!open) setDrawn(null);
    });
  }, [ref, open]);
  return page ?? drawn;
}
