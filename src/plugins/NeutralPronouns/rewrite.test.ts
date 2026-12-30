import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neutralize, neutralizeBlocks } from './rewrite.ts';
import type { Block } from '$slick';

test('rewrites pronouns and nearby verbs', () => {
  assert.equal(neutralize('She says he is late with his bag.'), 'They say they are late with their bag.');
});

test('an escaped pronoun is sent unchanged, without the escape', () => {
  assert.equal(neutralize('\\She says hi to her mom', '\\'), 'She says hi to their mom');
  assert.equal(neutralize('is \\he here? ask \\him', '\\'), 'is he here? ask him');
  assert.equal(neutralize("\\she's done", '\\'), "she's done");
});

test('the escape only applies to pronouns', () => {
  assert.equal(neutralize('C:\\the path', '\\'), 'C:\\the path');
});

test('multi-character escapes work', () => {
  assert.equal(neutralize('!!he and she', '!!'), 'he and they');
});

test('with escaping off the escape is left alone', () => {
  assert.equal(neutralize('\\he left'), '\\they left');
});

test('neutralizeBlocks passes the escape through', () => {
  const blocks = [
    { type: 'rich_text', elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: '\\he and he' }] }] },
  ] as Block[];
  const [block] = neutralizeBlocks(blocks, '\\') as any[];
  assert.equal(block.elements[0].elements[0].text, 'he and they');
});

test('keeps the whole verb when dropping the third person ending', () => {
  for (const [verb, plural] of [
    ['lies', 'lie'],
    ['dies', 'die'],
    ['ties', 'tie'],
    ['unties', 'untie'],
    ['reties', 'retie'],
    ['freezes', 'freeze'],
    ['sneezes', 'sneeze'],
    ['amazes', 'amaze'],
    ['caches', 'cache'],
    ['focuses', 'focus'],
    ['refocuses', 'refocus'],
    ['quizzes', 'quiz'],
    ['buzzes', 'buzz'],
    ['waltzes', 'waltz'],
    ['tries', 'try'],
    ['watches', 'watch'],
    ['goes', 'go'],
  ])
    assert.equal(neutralize(`he ${verb}`), `they ${plural}`);
});
