import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CallSurface } from '../../ui/callNavigation.ts';
import { createCallPresentation, type WindowSurface } from '../../ui/presentation.ts';

function fakeWindow(name: string) {
  const listeners = new Set<() => void>();
  return {
    name,
    document: { name } as unknown as Document,
    closed: false,
    focused: 0,
    close() {
      this.closed = true;
    },
    focus() {
      this.focused++;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    /** The user closes the window. */
    hide: () => [...listeners].forEach((listener) => listener()),
  };
}

function setup({ blocked = false } = {}) {
  const slackDocument = { name: 'slack' } as unknown as Document;
  const log: string[] = [];
  const opened: Record<string, ReturnType<typeof fakeWindow>[]> = { popout: [], pip: [] };
  const presentation = createCallPresentation({
    document: slackDocument,
    open: (surface: WindowSurface) => {
      if (blocked) return null;
      const window = fakeWindow(surface);
      opened[surface].push(window);
      return window as unknown as Window;
    },
    mount: (document, surface) => {
      log.push(`mount ${(document as unknown as { name: string }).name} as ${surface}`);
      return () => log.push(`unmount ${surface}`);
    },
    onClose: () => log.push('closed'),
    onBlocked: () => log.push('blocked'),
    onSurfaceChange: (surface: CallSurface) => log.push(`surface ${surface}`),
  });
  return { presentation, log, opened };
}

describe('createCallPresentation', () => {
  it('reopens a closed window, then forgets it when explicitly moved into Slack', () => {
    const { presentation, opened } = setup();
    presentation.show('popout');
    opened.popout[0].hide();
    assert.equal(presentation.surface(), 'slack');
    presentation.restore();
    assert.equal(opened.popout.length, 2);
    presentation.restore();
    assert.equal(opened.popout[1].focused, 2);
    presentation.show('slack');
    presentation.restore();
    assert.equal(presentation.surface(), 'slack');
  });

  it('returns from picture in picture to the previous full view', () => {
    const { presentation } = setup();
    for (const full of ['popout', 'slack'] as const) {
      presentation.show(full);
      presentation.show('pip');
      presentation.restoreFull();
      assert.equal(presentation.surface(), full);
    }
  });

  it('shows the call on one surface at a time', () => {
    const { presentation, log, opened } = setup();
    presentation.show('slack');
    presentation.show('popout');
    presentation.show('pip');
    assert.equal(opened.popout[0].closed, true);
    assert.equal(opened.pip[0].closed, false);
    assert.equal(presentation.surface(), 'pip');
    assert.deepEqual(log, [
      'mount slack as slack',
      'surface slack',
      'unmount slack',
      'mount popout as popout',
      'surface popout',
      'unmount popout',
      'mount pip as pip',
      'surface pip',
    ]);
  });

  it('brings an open window forward instead of reopening it', () => {
    const { presentation, log, opened } = setup();
    presentation.show('pip');
    const before = log.length;
    presentation.show('pip');
    assert.equal(opened.pip.length, 1);
    assert.equal(opened.pip[0].focused, 2);
    assert.equal(log.length, before);
  });

  it('moves the call into Slack when its window is closed, without leaving or focusing anything', () => {
    for (const surface of ['popout', 'pip'] as const) {
      const { presentation, log, opened } = setup();
      presentation.show(surface);
      const window = opened[surface][0];
      const focused = window.focused;
      log.length = 0;
      window.hide();
      assert.equal(presentation.surface(), 'slack');
      assert.equal(window.focused, focused);
      assert.deepEqual(log, [`unmount ${surface}`, 'closed', 'mount slack as slack', 'surface slack']);
    }
  });

  it('stays in Slack when the window is blocked', () => {
    const { presentation, log } = setup({ blocked: true });
    presentation.show('pip');
    assert.equal(presentation.surface(), 'slack');
    assert.deepEqual(log, ['blocked', 'mount slack as slack', 'surface slack']);
  });

  it('closes its window on dispose without treating that as the user closing it', () => {
    const { presentation, log, opened } = setup();
    presentation.show('popout');
    log.length = 0;
    presentation.dispose();
    opened.popout[0].hide();
    assert.equal(opened.popout[0].closed, true);
    assert.deepEqual(log, ['unmount popout', 'surface slack']);
  });
});
