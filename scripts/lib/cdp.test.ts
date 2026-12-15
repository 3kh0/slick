import assert from 'node:assert/strict';
import test from 'node:test';
import { parseKey, slackPages, type Target } from './cdp.ts';
import { consoleText } from './devMonitor.ts';

const target = (over: Partial<Target>): Target => ({
  id: 'id',
  type: 'page',
  url: 'https://app.slack.com/client/T1/C1',
  title: 'Slack',
  webSocketDebuggerUrl: 'ws://x',
  ...over,
});

test('slackPages keeps only Slack client pages', () => {
  const targets = [
    target({ id: 'a', title: 'Hack Club - Slack' }),
    target({ id: 'b', url: 'https://app.slack.com/client/T2/C9', title: 'Other' }),
    target({ id: 'sw', type: 'service_worker', url: 'https://app.slack.com/service-worker.js' }),
    target({ id: 'devtools', url: 'devtools://devtools/bundled/inspector.html' }),
    target({ id: 'nows', webSocketDebuggerUrl: undefined }),
  ];
  assert.deepEqual(
    slackPages(targets).map((t) => t.id),
    ['a', 'b'],
  );
});

test('parseKey handles named keys, characters and modifiers', () => {
  assert.deepEqual(parseKey('Enter'), {
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    modifiers: 0,
    text: '\r',
  });
  assert.deepEqual(parseKey('e'), { key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 0, text: 'e' });
  assert.deepEqual(parseKey('Meta+K'), {
    key: 'k',
    code: 'KeyK',
    windowsVirtualKeyCode: 75,
    modifiers: 4,
    text: undefined,
  });
  assert.equal(parseKey('Shift+a').key, 'A');
  assert.equal(parseKey('Shift+a').text, 'A');
  assert.equal(parseKey('Ctrl+Shift+ArrowUp').modifiers, 10);
  assert.equal(parseKey('Ctrl+Shift+ArrowUp').text, undefined);
  assert.throws(() => parseKey('Hyper+a'), /unknown modifier/);
  assert.throws(() => parseKey('F13'), /unknown key/);
});

test('consoleText joins arguments and truncates long output', () => {
  assert.equal(
    consoleText([
      { type: 'string', value: '[slick] hi' },
      { type: 'number', value: 3 },
      { type: 'object', description: 'Object' },
    ]),
    '[slick] hi 3 Object',
  );
  const long = consoleText([{ type: 'string', value: 'x'.repeat(5_000) }]);
  assert.equal(long.length, 4_001);
});
