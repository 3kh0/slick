import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pluginPopupOptions, popupOptions } from './popupOptions.ts';

const popup = (frameName: string, url = 'about:blank', features = 'popup=yes') => ({ url, frameName, features });

test('an inline title bar only changes Slick popups on macOS', () => {
  assert.deepEqual(popupOptions(popup('slick-huddle-T1', 'about:blank', 'popup=yes,slick-titlebar=inline'), 'darwin'), {
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
  });
  assert.deepEqual(
    popupOptions(popup('slick-huddle-T1', 'about:blank', 'popup=yes,slick-titlebar=inline'), 'win32'),
    {},
  );
});

test('plugins add options to Slick popups only', () => {
  const frameless = { id: 'A', popup: () => ({ frame: false }) };
  assert.deepEqual(pluginPopupOptions(popup('slick-huddle-pip-T1'), [frameless]), { frame: false });
  assert.deepEqual(pluginPopupOptions(popup('huddle_C1'), [frameless]), {});
  assert.deepEqual(pluginPopupOptions(popup('slick-x', 'https://example.com/'), [frameless]), {});
});

test("plugin popup options can't change webPreferences, and a throwing plugin is skipped", () => {
  const error = console.error;
  console.error = () => {};
  try {
    const options = pluginPopupOptions(popup('slick-huddle-pip-T1'), [
      { id: 'A', popup: () => ({ frame: false, webPreferences: { nodeIntegration: true } }) },
      {
        id: 'B',
        popup: () => {
          throw new Error('nope');
        },
      },
      { id: 'C', popup: ({ frameName }) => (frameName.includes('pip') ? { alwaysOnTop: true } : undefined) },
    ]);
    assert.deepEqual(options, { frame: false, alwaysOnTop: true });
  } finally {
    console.error = error;
  }
});
