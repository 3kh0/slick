import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createPopoutMemory } from '../../ui/popoutWindow.ts';

function storage(saved: string | null = null) {
  return {
    getItem: () => saved,
    setItem: (_: string, value: string) => {
      saved = value;
    },
  };
}

it('opens at the default size until there is something to restore', () => {
  for (const saved of [null, 'nonsense', '{"left":1}', '{"left":0,"top":0,"width":0,"height":0}'])
    assert.equal(createPopoutMemory(storage(saved)).features(), 'width=960,height=720');
  const kept = storage();
  createPopoutMemory(kept).save({ left: -900, top: 40, width: 800, height: 600 });
  assert.equal(createPopoutMemory(kept).features(), 'left=-900,top=40,width=800,height=600');
});

it('follows a browser window, but not while it fills the screen', () => {
  const memory = createPopoutMemory(storage());
  const view = Object.assign(new EventTarget(), {
    document: { fullscreenElement: null },
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 10,
    screenY: 20,
    innerWidth: 700,
    innerHeight: 500,
    outerWidth: 700,
    outerHeight: 530,
    setTimeout,
    clearTimeout,
  });
  const stop = memory.watch(view as unknown as Window);
  view.dispatchEvent(new Event('pagehide'));
  assert.equal(memory.features(), 'left=10,top=20,width=700,height=500');
  Object.assign(view, {
    screenX: 0,
    screenY: 0,
    outerWidth: 1440,
    outerHeight: 900,
    innerWidth: 1440,
    innerHeight: 870,
  });
  stop();
  assert.equal(memory.features(), 'left=10,top=20,width=700,height=500');
});
