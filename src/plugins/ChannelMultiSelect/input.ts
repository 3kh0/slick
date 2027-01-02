import type { Row, Section, Selection } from './selection.ts';

export type Controls = {
  rows: Row[];
  selected: Selection;
  busy: boolean;
  eligible: (id: string) => boolean;
  select: (row: Row, shift: boolean) => void;
  clear: () => void;
  context: (event: MouseEvent, row: Row) => void;
  move: (section: Section) => void;
  destinations: () => Section[];
};

export function bindSidebar(sidebar: HTMLElement, current: () => Controls, signal: AbortSignal) {
  const options = { capture: true, signal };
  function item(event: MouseEvent) {
    if (!(event.target instanceof Element) || !sidebar.contains(event.target)) return;
    const element = event.target.closest<HTMLElement>('[data-item-key]');
    if (!element) return;
    const row = current().rows.find((r) => r.key === element.dataset.itemKey);
    if (row) return { row, element };
  }

  function click(event: MouseEvent) {
    const controls = current();
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof Element))
      return;
    const checkbox = event.target.closest('.slick-cms-check');
    if (!checkbox && !event.shiftKey && !controls.selected.ids.size) return;
    const hit = item(event);
    if (!hit) return;
    const { row, element } = hit;
    if (row.type === 'sectionHeading') {
      if (!event.shiftKey || !row.channelIds?.some(controls.eligible)) return;
    } else {
      if (row.type !== 'channel' || !controls.eligible(row.id)) return;
      const button = event.target.closest('button,input,a,[role=button],[role=checkbox]');
      if (!checkbox && button && element.contains(button) && !button.matches('[data-qa-channel-sidebar-channel-id]'))
        return;
    }
    event.stopImmediatePropagation();
    if (event.type === 'mousedown' && checkbox) event.preventDefault();
    if (event.type !== 'click') return;
    event.preventDefault();
    if (!controls.busy) controls.select(row, event.shiftKey);
  }

  sidebar.addEventListener('pointerdown', click, options);
  sidebar.addEventListener('mousedown', click, options);
  sidebar.addEventListener('click', click, options);
  sidebar.addEventListener(
    'contextmenu',
    (event: MouseEvent) => {
      const hit = item(event);
      const controls = current();
      if (!hit || hit.row.type !== 'channel' || !controls.selected.ids.has(hit.row.id)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!controls.busy) controls.context(event, hit.row);
    },
    options,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      const controls = current();
      if (event.key !== 'Escape' || !controls.selected.ids.size || controls.busy) return;
      const popup = document.querySelector<HTMLElement>('.slick-cms-popup:popover-open');
      if (popup) {
        event.preventDefault();
        event.stopImmediatePropagation();
        popup.hidePopover();
        return;
      }
      if (
        document.querySelector(':popover-open') ||
        Array.from(document.querySelectorAll('[role=dialog],[role=alertdialog]')).some((dialog) => dialog.clientWidth)
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      controls.clear();
    },
    options,
  );

  let dragging = false;
  let target: HTMLElement | undefined;
  function highlight(next?: HTMLElement) {
    if (target === next) return;
    target?.classList.remove('slick-cms-drop');
    target = next;
    target?.classList.add('slick-cms-drop');
  }
  signal.addEventListener('abort', () => highlight(), { once: true });
  window.addEventListener(
    'dragstart',
    (event) => {
      const hit = item(event);
      const { selected, busy } = current();
      if (!hit || hit.row.type !== 'channel' || !selected.ids.size) return;
      event.stopImmediatePropagation();
      if (busy || !selected.ids.has(hit.row.id) || !event.dataTransfer) {
        event.preventDefault();
        return;
      }
      dragging = true;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-slick-channels', String(selected.ids.size));
    },
    options,
  );
  function drop(event: DragEvent) {
    if (!dragging) return;
    event.stopImmediatePropagation();
    const hit = item(event);
    const section =
      hit &&
      current()
        .destinations()
        .find((s) => s.id === hit.row.channelSection?.id);
    if (section) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    }
    if (event.type === 'dragover') {
      highlight(section ? hit?.element : undefined);
    } else {
      dragging = false;
      highlight();
      if (section && !current().busy) current().move(section);
    }
  }
  window.addEventListener('dragover', drop, options);
  window.addEventListener('drop', drop, options);
  window.addEventListener(
    'dragend',
    () => {
      dragging = false;
      highlight();
    },
    options,
  );
}
