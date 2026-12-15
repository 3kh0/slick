// Inserting or removing a <body> child that has a later sibling restyles the
// whole document: Slack's `.x > * + *`-style rules give Blink a whole-subtree
// sibling invalidation set. Modals did both on every open and close.

const TRAP = 'data-react-modal-body-trap';
const DRAG_ID = 'suppress-drag-regions-id';
// Exactly what Slack's Popover builds; anything else keeps Slack's own code.
const DRAG_STYLE =
  '{position:"fixed",top:"0",left:"0",width:"100vw",height:"100vh",pointerEvents:"none",WebkitAppRegion:"no-drag"}';
const FIBER_DEPTH = 30;

type ModalClass = { setKeepBodyTrap(keep: boolean): void };

export type Stoppable = { stop(): void };

/**
 * Each react-modal copy Slack bundles re-inserts its focus traps before the app
 * on every open. Its own `keepBodyTrap` mode leaves them in place and only flips
 * `tabindex`, so adopt every copy the first time one of its modals opens.
 */
export function keepBodyTraps(fiberOf: (node: Element) => any): Stoppable {
  const adopted = new Set<ModalClass>();
  const adopt = () => {
    for (const overlay of document.querySelectorAll('body > .ReactModalPortal > *')) {
      let fiber = fiberOf(overlay);
      for (let depth = 0; fiber && depth < FIBER_DEPTH; depth++, fiber = fiber.return) {
        const type = fiber.stateNode?.constructor;
        if (typeof type?.setKeepBodyTrap !== 'function') continue;
        if (!adopted.has(type)) {
          adopted.add(type);
          type.setKeepBodyTrap(true);
        }
        break;
      }
    }
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && node.hasAttribute(TRAP)) return adopt();
      }
    }
  });
  observer.observe(document.body, { childList: true });

  return {
    stop() {
      observer.disconnect();
      for (const type of adopted) type.setKeepBodyTrap(false);
      // A kept trap with tabindex -1 belongs to a copy with no open modal; react-modal re-inserts it on next open.
      for (const trap of document.querySelectorAll(`body > [${TRAP}][tabindex="-1"]`)) trap.remove();
    },
  };
}

type DragPopover = {
  props: { windowRef?: { deref(): Window | undefined } };
  hasAcquiredDragRegionSuppression?: boolean;
  acquireDragRegionSuppression(): void;
  releaseDragRegionSuppression(): void;
};

// waitForComponent runs this filter on every export before its own name check.
export function isDragPopover(component: any): boolean {
  if (typeof component !== 'function' || (component.displayName || component.name) !== 'Popover') return false;
  const proto = component.prototype;
  if (typeof proto?.acquireDragRegionSuppression !== 'function') return false;
  if (typeof proto.releaseDragRegionSuppression !== 'function') return false;
  const source = Function.prototype.toString.call(proto.acquireDragRegionSuppression);
  return source.includes(`"${DRAG_ID}"`) && source.includes(DRAG_STYLE) && source.includes('body.appendChild(');
}

/**
 * Slack's Popover appends a no-drag overlay after the modal and removes it once
 * the modal is gone, so the modal's own removal is never the last child. Keep
 * one overlay per document and hide it instead.
 */
export function persistDragSuppression(component: unknown): Stoppable {
  const proto = (component as { prototype: DragPopover }).prototype;
  const original = {
    acquire: proto.acquireDragRegionSuppression,
    release: proto.releaseDragRegionSuppression,
  };
  const overlays = new Map<Document, { element: HTMLElement; holders: Set<DragPopover> }>();
  const documentOf = (popover: DragPopover) => popover.props.windowRef?.deref()?.document;
  const owner = (popover: DragPopover) => {
    const doc = documentOf(popover);
    const overlay = doc && overlays.get(doc);
    return overlay?.holders.has(popover) ? overlay : undefined;
  };

  const acquire = function (this: DragPopover) {
    const doc = documentOf(this);
    if (!doc || this.hasAcquiredDragRegionSuppression) return;
    this.hasAcquiredDragRegionSuppression = true;
    // A closed pop-out window's document would otherwise stay reachable until Snappy stops.
    for (const other of overlays.keys()) if (!other.defaultView) overlays.delete(other);
    let overlay = overlays.get(doc);
    if (!overlay?.element.isConnected) {
      const element = doc.createElement('div');
      element.id = DRAG_ID;
      Object.assign(element.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
      });
      element.style.setProperty('-webkit-app-region', 'no-drag');
      doc.body.appendChild(element);
      overlay = { element, holders: new Set() };
      overlays.set(doc, overlay);
    }
    if (!overlay.holders.size) overlay.element.style.removeProperty('display');
    overlay.holders.add(this);
  };
  const release = function (this: DragPopover) {
    const overlay = owner(this);
    if (!overlay) return original.release.call(this);
    this.hasAcquiredDragRegionSuppression = false;
    overlay.holders.delete(this);
    if (!overlay.holders.size) overlay.element.style.display = 'none';
  };
  proto.acquireDragRegionSuppression = acquire;
  proto.releaseDragRegionSuppression = release;

  return {
    stop() {
      if (proto.acquireDragRegionSuppression === acquire) proto.acquireDragRegionSuppression = original.acquire;
      if (proto.releaseDragRegionSuppression === release) proto.releaseDragRegionSuppression = original.release;
      for (const { element, holders } of overlays.values()) {
        element.remove();
        // Hand open popovers to Slack's own bookkeeping so their release still clears the overlay.
        for (const popover of holders) {
          popover.hasAcquiredDragRegionSuppression = false;
          try {
            original.acquire.call(popover);
          } catch {}
        }
      }
      overlays.clear();
    },
  };
}
