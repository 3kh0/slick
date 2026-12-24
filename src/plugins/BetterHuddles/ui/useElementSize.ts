/** An element's content size, kept current as it resizes. */
export function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  React.useLayoutEffect(() => {
    const element = ref.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return;
    // Pop-outs must observe outside the main window's resize hold.
    const observer = new view.ResizeObserver(([observed]) => {
      setSize({ width: observed.contentRect.width, height: observed.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
