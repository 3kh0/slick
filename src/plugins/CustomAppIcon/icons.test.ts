import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingShown } from '../../shared/settings.ts';
import { pairedIcon } from './icons.ts';
import { settings } from './meta.ts';

test('pairedIcon gives the normal design in light mode and the inverted one in dark', () => {
  for (const [normal, inverted] of [
    ['slick', 'inverted'],
    ['slack', 'slack-inverted'],
    ['pride', 'pride-inverted'],
  ])
    for (const icon of [normal, inverted]) {
      assert.equal(pairedIcon(icon, false), normal);
      assert.equal(pairedIcon(icon, true), inverted);
    }
});

test('pairedIcon leaves custom and unknown icons alone', () => {
  for (const icon of ['custom', 'missing']) {
    assert.equal(pairedIcon(icon, false), icon);
    assert.equal(pairedIcon(icon, true), icon);
  }
});

test('Appearance is hidden while auto-switch is on', () => {
  assert.equal(settingShown(settings, settings.appearance, { autoInvert: false }), true);
  assert.equal(settingShown(settings, settings.appearance, { autoInvert: true }), false);
});
