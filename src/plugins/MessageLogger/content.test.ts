import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffWordsWithSpace } from 'diff';
import { clip, messageText, tokenCodec } from './content.ts';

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

test('numeric emoji names are emoji but times are not', () => {
  const codec = tokenCodec();
  assert.deepEqual(
    codec.decode(codec.encode(':+1: :100: :333: at 10:30:00')).filter((part) => typeof part !== 'string'),
    [{ token: ':+1:' }, { token: ':100:' }, { token: ':333:' }],
  );
});

test('an empty mention label and a clipped mention leave nothing stray', () => {
  assert.equal(messageText({ text: 'see <#C0123ABCD|> now' }), 'see <#C0123ABCD> now');
  assert.equal(clip('hi <@U0123ABCD>', 12), 'hi ');
  assert.equal(clip('1 < 2 and more', 9), '1 < 2 and');
});

test('editing a mention into literal code is logged and rendered as text', () => {
  const mention = messageText({ blocks: [{ type: 'user', user_id: 'U0123ABCD' }] });
  const literal = messageText({ blocks: [{ type: 'text', text: '<@U0123ABCD>', style: { code: true } }] });
  assert.notEqual(mention, literal);
  assert.equal(literal, messageText({ text: '&lt;@U0123ABCD&gt;' }));
  const codec = tokenCodec();
  const before = codec.encode(mention);
  const after = codec.encode(literal);
  assert.notEqual(before, after);
  assert.deepEqual(codec.decode(before), [{ token: '<@U0123ABCD>' }]);
  assert.deepEqual(codec.decode(after), ['<@U0123ABCD>']);
});

test('private-use characters stay literal across both sides of a diff', () => {
  const codec = tokenCodec();
  const literal = '\ue000\uf8ff\u{f0000}';
  const before = codec.encode(literal);
  const after = codec.encode(':wave:' + literal);
  assert.equal(codec.decode(before).join(''), literal);
  const diff = diffWordsWithSpace(before, after);
  assert.deepEqual(
    diff.filter((part) => part.added).flatMap((part) => codec.decode(part.value)),
    [{ token: ':wave:' }],
  );
  const [emoji, ...rest] = codec.decode(after);
  assert.deepEqual(emoji, { token: ':wave:' });
  assert.equal(rest.join(''), literal);
});
