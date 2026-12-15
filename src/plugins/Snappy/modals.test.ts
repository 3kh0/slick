import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { isDragPopover, keepBodyTraps, persistDragSuppression } from './modals.ts';

function stubGlobal(t: TestContext, name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
}

// Shaped like Slack's minified Popover methods; only their source is inspected.
const slackAcquire = new Function(
  `let e=this.props.windowRef.deref()?.document;if(!e||this.hasAcquiredDragRegionSuppression)return;this.hasAcquiredDragRegionSuppression=!0;let t=I.get(e);if(t){t.openCount+=1;return}let n=e.createElement("div");n.id="suppress-drag-regions-id",Object.assign(n.style,{position:"fixed",top:"0",left:"0",width:"100vw",height:"100vh",pointerEvents:"none",WebkitAppRegion:"no-drag"}),e.body.appendChild(n),I.set(e,{element:n,openCount:1})`,
);

test('recognizes only the exact drag-region overlay Slack builds', () => {
  const popover = (acquire: unknown, displayName = 'Popover') =>
    Object.assign(function () {}, {
      displayName,
      prototype: { acquireDragRegionSuppression: acquire, releaseDragRegionSuppression() {} },
    });
  assert.equal(isDragPopover(popover(slackAcquire)), true);
  assert.equal(isDragPopover(popover(new Function(String(slackAcquire).replace('"100vh"', '"90vh"')))), false);
  assert.equal(isDragPopover(popover(slackAcquire, 'Tooltip')), false);
  const noRelease = Object.assign(function () {}, {
    displayName: 'Popover',
    prototype: { acquireDragRegionSuppression: slackAcquire },
  });
  assert.equal(isDragPopover(noRelease), false);
  assert.equal(isDragPopover(undefined), false);
});

function fakeDocument() {
  const children: any[] = [];
  const body = {
    children,
    appendChild(node: any) {
      children.push(node);
      node.isConnected = true;
    },
  };
  const createElement = () => {
    const style: Record<string, string> = {};
    const element: any = {
      id: '',
      isConnected: false,
      style: Object.assign(style, {
        setProperty: (name: string, value: string) => (style[name] = value),
        removeProperty: (name: string) => delete style[name],
      }),
      remove() {
        children.splice(children.indexOf(element), 1);
        element.isConnected = false;
      },
    };
    return element;
  };
  return { body, createElement, defaultView: {} as object | null };
}

test('keeps one hidden overlay per document and restores Slack ownership on stop', () => {
  const doc = fakeDocument();
  const originalCalls: string[] = [];
  class Popover {
    hasAcquiredDragRegionSuppression = false;
    props = { windowRef: { deref: () => ({ document: doc }) } };
    acquireDragRegionSuppression() {
      originalCalls.push('acquire');
      this.hasAcquiredDragRegionSuppression = true;
    }
    releaseDragRegionSuppression() {
      originalCalls.push('release');
      this.hasAcquiredDragRegionSuppression = false;
    }
  }
  const original = { ...Object.getOwnPropertyDescriptors(Popover.prototype) };
  const earlier = new Popover();
  earlier.acquireDragRegionSuppression();
  originalCalls.length = 0;

  const handle = persistDragSuppression(Popover);
  const a = new Popover();
  const b = new Popover();
  a.acquireDragRegionSuppression();
  b.acquireDragRegionSuppression();
  assert.equal(doc.body.children.length, 1);
  const overlay = doc.body.children[0];
  assert.equal(overlay.id, 'suppress-drag-regions-id');
  assert.equal(overlay.style['-webkit-app-region'], 'no-drag');
  a.releaseDragRegionSuppression();
  assert.notEqual(overlay.style.display, 'none');
  b.releaseDragRegionSuppression();
  assert.equal(overlay.style.display, 'none');
  assert.equal(doc.body.children.length, 1);

  a.acquireDragRegionSuppression();
  assert.equal(overlay.style.display, undefined);
  assert.equal(doc.body.children.length, 1);

  earlier.releaseDragRegionSuppression();
  assert.deepEqual(originalCalls, ['release']);

  handle.stop();
  assert.equal(Popover.prototype.acquireDragRegionSuppression, original.acquireDragRegionSuppression.value);
  assert.equal(Popover.prototype.releaseDragRegionSuppression, original.releaseDragRegionSuppression.value);
  assert.equal(doc.body.children.length, 0);
  assert.deepEqual(originalCalls, ['release', 'acquire']);
  assert.equal(a.hasAcquiredDragRegionSuppression, true);
});

test('adopts each react-modal copy once its trap appears and releases them on stop', (t) => {
  let callback: ((records: unknown[]) => void) | undefined;
  let disconnected = false;
  stubGlobal(
    t,
    'MutationObserver',
    class {
      constructor(fn: (records: unknown[]) => void) {
        callback = fn;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    },
  );
  class FakeElement {
    attrs: Record<string, string>;
    constructor(attrs: Record<string, string> = {}) {
      this.attrs = attrs;
    }
    hasAttribute(name: string) {
      return name in this.attrs;
    }
  }
  stubGlobal(t, 'HTMLElement', FakeElement);

  const keep: boolean[] = [];
  class Modal {
    readonly props = {};
    static setKeepBodyTrap(value: boolean) {
      keep.push(value);
    }
  }
  const modalFiber = { stateNode: new Modal(), return: null };
  const overlay = {};
  const fibers = new Map<object, object>([
    [overlay, { stateNode: null, return: { stateNode: {}, return: modalFiber } }],
  ]);
  const removed: unknown[] = [];
  const kept = { remove: () => removed.push(kept) };
  stubGlobal(t, 'document', {
    body: {},
    querySelectorAll: (selector: string) => (selector.includes('ReactModalPortal') ? [overlay] : [kept]),
  });

  const handle = keepBodyTraps((node) => fibers.get(node));
  callback!([{ addedNodes: [new FakeElement({ class: 'x' })] }]);
  assert.deepEqual(keep, []);
  callback!([{ addedNodes: [new FakeElement({ 'data-react-modal-body-trap': '' })] }]);
  callback!([{ addedNodes: [new FakeElement({ 'data-react-modal-body-trap': '' })] }]);
  assert.deepEqual(keep, [true]);

  handle.stop();
  assert.equal(disconnected, true);
  assert.deepEqual(keep, [true, false]);
  assert.deepEqual(removed, [kept]);
});

test('forgets the overlay of a closed window', () => {
  const closed = fakeDocument();
  const open = fakeDocument();
  class Popover {
    hasAcquiredDragRegionSuppression = false;
    readonly doc: ReturnType<typeof fakeDocument>;
    constructor(doc: ReturnType<typeof fakeDocument>) {
      this.doc = doc;
    }
    get props() {
      return { windowRef: { deref: () => ({ document: this.doc }) } };
    }
    acquireDragRegionSuppression() {}
    releaseDragRegionSuppression() {}
  }
  const handle = persistDragSuppression(Popover);
  new Popover(closed).acquireDragRegionSuppression();
  closed.defaultView = null;
  new Popover(open).acquireDragRegionSuppression();
  handle.stop();
  assert.equal(open.body.children.length, 0);
  assert.equal(closed.body.children.length, 1, 'no longer tracked, so stop leaves the closed window alone');
});
