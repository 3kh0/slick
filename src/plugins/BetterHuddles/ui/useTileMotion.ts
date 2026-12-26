export function useTileMotion(ref: React.RefObject<HTMLElement | null>, layout: string, bounds: string) {
  const running = React.useRef<Animation[]>([]);
  const last = React.useRef<{ bounds: string; boxes: Map<string, DOMRect> } | null>(null);
  React.useLayoutEffect(() => {
    const root = ref.current;
    const view = root?.ownerDocument.defaultView;
    if (!root || !view) return;
    const previous = last.current;
    const animate = previous?.bounds === bounds && !view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tiles = [...root.querySelectorAll<HTMLElement>('[data-stage-key]')];
    for (const animation of running.current) animation.cancel();
    running.current = [];
    const boxes = new Map(tiles.map((tile) => [tile.dataset.stageKey!, tile.getBoundingClientRect()]));
    last.current = { bounds, boxes };
    if (!animate || !previous.boxes.size) return;
    for (const tile of tiles) {
      const id = tile.dataset.stageKey!;
      const from = previous.boxes.get(id);
      const to = boxes.get(id)!;
      if (!to.width || !to.height) continue;
      const motion = { id: 'sbh-move', duration: 200, easing: 'ease-out' };
      if (!from) {
        running.current.push(tile.animate([{ opacity: 0 }, { opacity: 1 }], motion));
      } else if (from.x !== to.x || from.y !== to.y || from.width !== to.width || from.height !== to.height) {
        const dx = from.x - to.x + (from.width - to.width) / 2;
        const dy = from.y - to.y + (from.height - to.height) / 2;
        const transform = `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`;
        running.current.push(tile.animate([{ transform }, { transform: 'none' }], motion));
      }
    }
  }, [ref, layout, bounds]);
}
