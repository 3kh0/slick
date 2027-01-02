/** Long enough for the click that focused the window to arrive. */
const SETTLE_MS = 120;

/**
 * Whether the window has focus. It turns true only once the click that focused
 * it is over, so nothing moves under the pointer mid-click.
 */
export function useAppFocus(view: Window): boolean {
  const [focused, setFocused] = React.useState(() => view.document.hasFocus());
  React.useEffect(() => {
    let timer: number | undefined;
    let pressed = false;
    const settle = () => {
      view.clearTimeout(timer);
      if (!pressed) timer = view.setTimeout(() => setFocused(view.document.hasFocus()), SETTLE_MS);
    };
    const onDown = () => {
      pressed = true;
      view.clearTimeout(timer);
    };
    const onUp = () => {
      pressed = false;
      settle();
    };
    const onBlur = () => {
      pressed = false;
      settle();
    };
    settle();
    view.addEventListener('focus', settle);
    view.addEventListener('blur', onBlur);
    view.addEventListener('pointerdown', onDown, true);
    view.addEventListener('pointerup', onUp, true);
    view.addEventListener('pointercancel', onUp, true);
    return () => {
      view.clearTimeout(timer);
      view.removeEventListener('focus', settle);
      view.removeEventListener('blur', onBlur);
      view.removeEventListener('pointerdown', onDown, true);
      view.removeEventListener('pointerup', onUp, true);
      view.removeEventListener('pointercancel', onUp, true);
    };
  }, [view]);
  return focused;
}
