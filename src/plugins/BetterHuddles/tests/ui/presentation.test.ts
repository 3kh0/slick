import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CallSurface } from '../../ui/callNavigation.ts';
import { createCallPresentation, type WindowSurface } from '../../ui/presentation.ts';

function fakeWindow(name: string) {
  const events = new EventTarget();
  const window = {
    name,
    active: false,
    document: { name, hasFocus: () => window.active } as unknown as Document,
    closed: false,
    focused: 0,
    close() {
      this.closed = true;
    },
    focus() {
      this.focused++;
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    blur: () => events.dispatchEvent(new Event('blur')),
    refocus: () => events.dispatchEvent(new Event('focus')),
    /** The user closes the window. */
    hide: () => events.dispatchEvent(new Event('pagehide')),
  };
  return window;
}

function setup({ blocked = false, focusPip }: { blocked?: boolean; focusPip?: (name: string) => void } = {}) {
  const slack = fakeWindow('slack');
  const slackDocument = Object.assign(slack.document, { defaultView: slack });
  const log: string[] = [];
  const restored: string[] = [];
  const opened: Record<string, ReturnType<typeof fakeWindow>[]> = { popout: [], pip: [] };
  const presentation = createCallPresentation({
    document: slackDocument,
    focusPip,
    open: (surface: WindowSurface, automatic) => {
      if (blocked) return null;
      const window = fakeWindow(automatic ? 'automatic' : surface);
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
    onAutoPipChange: (visible) => log.push(`preview ${visible}`),
    onRestorePopout: (name) => restored.push(name),
  });
  return { presentation, log, opened, slack, restored };
}

describe('createCallPresentation', () => {
  it('shows a second, unfocused card only while the huddle window is blurred', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const full of ['slack', 'popout'] as const) {
      const { presentation, log, opened, slack } = setup();
      presentation.show(full);
      const owner = full === 'slack' ? slack : opened.popout[0];
      owner.blur();
      t.mock.timers.tick(500);
      assert.equal(opened.pip.length, 0);
      presentation.setAutoPip(true);
      log.length = 0;
      owner.blur();
      t.mock.timers.tick(500);
      owner.blur();
      t.mock.timers.tick(500);
      assert.equal(opened.pip.length, 1);
      assert.equal(opened.pip[0].focused, 0);
      assert.equal(presentation.surface(), full);
      owner.refocus();
      assert.equal(opened.pip[0].closed, true);
      assert.deepEqual(log, ['mount automatic as pip', 'preview true', 'unmount pip', 'preview false']);
      presentation.restore();
      assert.equal(presentation.surface(), full);
      assert.equal(owner.closed, false);
      presentation.dispose();
    }
  });

  it('waits for another app, not a switch between the huddle window and Slack', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { presentation, opened, slack } = setup();
    presentation.show('popout');
    presentation.setAutoPip(true);
    const popout = opened.popout[0];
    slack.active = true;
    popout.blur();
    slack.refocus();
    t.mock.timers.tick(500);
    assert.equal(opened.pip.length, 0);
    slack.active = false;
    slack.blur();
    t.mock.timers.tick(500);
    assert.equal(opened.pip.length, 1);
    slack.refocus();
    assert.equal(opened.pip[0].closed, true);
  });

  it('cancels pending previews on focus, disable, moving to manual PiP and teardown', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { presentation, opened, slack } = setup();
    presentation.show('slack');
    presentation.setAutoPip(true);
    slack.blur();
    slack.refocus();
    t.mock.timers.tick(500);
    slack.blur();
    presentation.setAutoPip(false);
    t.mock.timers.tick(500);
    assert.equal(opened.pip.length, 0);
    presentation.setAutoPip(true);
    slack.blur();
    presentation.show('pip');
    opened.pip[0].blur();
    slack.refocus();
    t.mock.timers.tick(500);
    assert.equal(opened.pip[0].closed, false);
    presentation.show('slack');
    slack.blur();
    presentation.dispose();
    slack.blur();
    t.mock.timers.tick(500);
    assert.equal(opened.pip.length, 1);
  });

  it('can dismiss an automatic card without minimizing or closing the call', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { presentation, log, opened, slack } = setup();
    presentation.show('slack');
    presentation.setAutoPip(true);
    slack.blur();
    t.mock.timers.tick(500);
    opened.pip[0].hide();
    assert.equal(log.includes('closed'), false);
    slack.refocus();
    slack.blur();
    t.mock.timers.tick(500);
    presentation.setAutoPip(false);
    assert.equal(opened.pip[1].closed, true);
    assert.equal(presentation.surface(), 'slack');
    assert.equal(log.filter((line) => line === 'preview false').length, 2);
  });

  it('always returns the rail tab to Slack without reopening a detached call', () => {
    for (const start of ['slack', 'popout', 'pip'] as const) {
      const { presentation, opened, slack } = setup();
      presentation.show(start);
      presentation.showInSlack();
      presentation.showInSlack();
      presentation.restore();
      assert.equal(presentation.surface(), 'slack');
      assert.equal(slack.closed, false);
      assert.ok([...opened.pip, ...opened.popout].every((window) => window.closed));
      presentation.dispose();
    }
  });

  it('dismisses visible and pending sharing previews from the tab until the next blur', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const start of ['slack', 'popout', 'pip'] as const) {
      const { presentation, opened, slack } = setup();
      presentation.show(start);
      presentation.setAutoPip(false, true);
      t.mock.timers.tick(200);
      presentation.showInSlack();
      t.mock.timers.tick(200);
      assert.equal(presentation.surface(), 'slack');
      assert.ok([...opened.pip, ...opened.popout].every((window) => window.closed));
      slack.blur();
      t.mock.timers.tick(200);
      assert.equal(opened.pip.at(-1)?.closed, false);
      presentation.dispose();
    }
  });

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

  it('brings the same pop-out forward when returning from an automatic preview', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { presentation, opened, restored } = setup();
    presentation.show('popout');
    const owner = opened.popout[0];
    owner.name = 'slick-huddle-T123';
    presentation.setAutoPip(true);
    owner.blur();
    t.mock.timers.tick(200);
    assert.deepEqual(restored, []);
    presentation.restoreFull();
    assert.deepEqual(restored, [owner.name]);
    assert.equal(opened.pip[0].closed, true);
    assert.equal(owner.closed, false);
    assert.equal(opened.popout.length, 1);
    assert.equal(owner.focused, 2);
    assert.equal(presentation.surface(), 'popout');
  });

  it('brings a pop-out forward when asked for it from Slack', () => {
    const { presentation, opened, restored } = setup();
    presentation.show('popout');
    presentation.restore();
    assert.deepEqual(restored, [opened.popout[0].name]);
  });

  it('returns from picture in picture to the previous full view', () => {
    const { presentation, restored } = setup();
    for (const full of ['popout', 'slack'] as const) {
      presentation.show(full);
      presentation.show('pip');
      presentation.restoreFull();
      assert.equal(presentation.surface(), full);
      assert.deepEqual(restored, ['popout']);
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

  it('leaves desktop PiP inactive until explicitly requested and never focuses Slack on leave', () => {
    const focused: string[] = [];
    const { presentation, slack, opened } = setup({ focusPip: (name) => focused.push(name) });
    presentation.show('pip');
    assert.equal(opened.pip[0].focused, 0);
    assert.deepEqual(focused, []);
    presentation.restore();
    assert.deepEqual(focused, ['pip']);
    presentation.show('slack');
    assert.equal(opened.pip[0].closed, true);
    assert.equal(slack.focused, 0);
  });

  it('stops sharing and leaves without bringing either full window forward', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const full of ['slack', 'popout'] as const) {
      const { presentation, slack, restored, opened } = setup();
      presentation.show(full);
      const owner = full === 'slack' ? slack : opened.popout[0];
      const initial = owner.focused;
      presentation.setAutoPip(false, true);
      t.mock.timers.tick(200);
      presentation.setAutoPip(false, false);
      assert.ok(opened.pip[0].closed);
      assert.equal(presentation.surface(), full);
      assert.equal(owner.focused, initial);
      presentation.show('slack');
      assert.deepEqual(restored, []);
      assert.equal(slack.focused, 0);
    }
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

it('keeps one floating toolbar while sharing, including when the call has focus', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { presentation, opened, slack } = setup();
  presentation.show('slack');
  slack.document.hasFocus = () => true;
  presentation.setAutoPip(false, true);
  t.mock.timers.tick(200);
  slack.refocus();
  presentation.restoreFull();
  assert.equal(opened.pip.length, 1);
  assert.equal(opened.pip[0].closed, false);
  presentation.show('popout');
  t.mock.timers.tick(200);
  assert.ok(opened.pip[0].closed);
  assert.equal(opened.pip.length, 2);
  presentation.setAutoPip(false, false);
  assert.ok(opened.pip[1].closed);
  presentation.dispose();
});
