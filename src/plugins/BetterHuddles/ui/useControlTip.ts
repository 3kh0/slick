const TIP_ROOM = 40;

export function useControlTip(label: string) {
  const cancel = React.useRef<() => void>(() => {});
  const hide = () => cancel.current();
  React.useEffect(() => hide, [label]);
  const show = (event: React.SyntheticEvent<HTMLButtonElement>) => {
    hide();
    const button = event.currentTarget;
    const doc = button.ownerDocument;
    const view = doc.defaultView;
    if (!view) return;
    const box = button.getBoundingClientRect();
    // No room inside picture in picture's small window, so let the system draw it.
    if (box.top < TIP_ROOM && view.innerHeight - box.bottom < TIP_ROOM) {
      button.title = label;
      return;
    }
    button.removeAttribute('title');
    const tip = doc.createElement('div');
    const timer = view.setTimeout(() => {
      if (!button.isConnected || button.ariaExpanded === 'true') return;
      const rect = button.getBoundingClientRect();
      tip.className = 'sbh-control-tip';
      tip.setAttribute('role', 'tooltip');
      tip.textContent = label;
      tip.popover = 'manual';
      (doc.fullscreenElement ?? doc.body).append(tip);
      tip.showPopover();
      const x = rect.left + (rect.width - tip.offsetWidth) / 2;
      tip.style.left = Math.max(6, Math.min(x, view.innerWidth - tip.offsetWidth - 6)) + 'px';
      const top = rect.top - tip.offsetHeight - 8;
      tip.style.top = (top >= 4 ? top : rect.bottom + 8) + 'px';
    }, 320);
    cancel.current = () => {
      view.clearTimeout(timer);
      tip.remove();
    };
  };
  return {
    onPointerEnter: show,
    onPointerLeave: hide,
    // Closing a menu hands focus back to its button; only keyboard users need the tip then.
    onFocus: (event: React.FocusEvent<HTMLButtonElement>) => {
      if (event.currentTarget.matches(':focus-visible')) show(event);
    },
    onBlur: hide,
    onPointerDown: hide,
    onKeyDown: hide,
  };
}
