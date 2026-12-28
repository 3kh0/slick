import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageText } from './content.ts';

// Slack stores a typed hex code as its own `color` element
const message = (value: string) => ({
  text: `use ${value} here`,
  blocks: [
    {
      type: 'rich_text',
      elements: [
        {
          type: 'rich_text_section',
          elements: [
            { type: 'text', text: 'use ' },
            { type: 'color', value },
            { type: 'text', text: ' here' },
          ],
        },
      ],
    },
  ],
});

test('logged text keeps hex color codes', () => {
  assert.equal(messageText(message('#EC3750')), 'use #EC3750 here');
});

test('changing only a hex color code counts as an edit', () => {
  assert.notEqual(messageText(message('#EC3750')), messageText(message('#33D6A6')));
});
