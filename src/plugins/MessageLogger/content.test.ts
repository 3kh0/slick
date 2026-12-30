import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageText, tokenCodec } from './content.ts';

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

test('logged text keeps mentions as mentions', () => {
  assert.equal(
    messageText({ text: '<!subteam^S0BC1QJLMHP|@stunties> <#C0123ABCD|general> <@U0123ABCD> <https://a.test|a>' }),
    '<!subteam^S0BC1QJLMHP> <#C0123ABCD> <@U0123ABCD> a',
  );
});

test('mentions and emoji stay whole, including ones older archives stored bare', () => {
  const codec = tokenCodec();
  const text = '!subteam^S0BC1QJLMHP @U0123ABCD #C0123ABCD <!here> :wave::skin-tone-2: at 10:30:00';
  assert.deepEqual(
    codec.decode(codec.encode(text)).filter((part) => typeof part !== 'string'),
    ['<!subteam^S0BC1QJLMHP>', '<@U0123ABCD>', '<#C0123ABCD>', '<!here>', ':wave::skin-tone-2:'].map((token) => ({
      token,
    })),
  );
});
