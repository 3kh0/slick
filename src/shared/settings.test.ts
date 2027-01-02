import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coerceSetting, settingShown, type SettingsSchema } from './settings.ts';

const schema = {
  parent: { type: 'boolean', label: 'Parent', default: true },
  mode: {
    type: 'select',
    label: 'Mode',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Auto' },
      { value: 'custom', label: 'Custom' },
    ],
    when: { setting: 'parent', is: true },
  },
  custom: { type: 'text', label: 'Custom', default: '', when: { setting: 'mode', is: 'custom' } },
  plain: { type: 'boolean', label: 'Plain', default: false },
  hidden: { type: 'boolean', label: 'Hidden', default: false, hidden: true },
} as const satisfies SettingsSchema;

const shown = (key: keyof typeof schema, values: Record<string, unknown>) => settingShown(schema, schema[key], values);

test('a when rule shows a setting only while the other setting matches', () => {
  assert.equal(shown('mode', { parent: true }), true);
  assert.equal(shown('mode', { parent: false }), false);
  assert.equal(shown('mode', {}), false);
  assert.equal(shown('plain', {}), true);
  assert.equal(shown('hidden', {}), false);
});

test('a when rule also hides a setting whose parent is hidden', () => {
  assert.equal(shown('custom', { parent: true, mode: 'custom' }), true);
  assert.equal(shown('custom', { parent: true, mode: 'auto' }), false);
  assert.equal(shown('custom', { parent: false, mode: 'custom' }), false);
});

test('a select reads a retired alias as the option that replaced it', () => {
  const layout = {
    type: 'select',
    label: 'Layout',
    default: 'a',
    options: [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B', aliases: ['old-b'] },
    ],
  } as const satisfies SettingsSchema[string];
  assert.equal(coerceSetting(layout, 'b'), 'b');
  assert.equal(coerceSetting(layout, 'old-b'), 'b');
  assert.equal(coerceSetting(layout, 'gone'), 'a');
});
