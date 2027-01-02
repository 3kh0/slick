import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { watchShortcut } from '../nativeShortcut.ts';

function fixture() {
  const input = new PassThrough();
  const events: unknown[][] = [];
  const reader = watchShortcut(
    input,
    (...args) => events.push(args),
    () => events.push(['failed']),
  );
  return { input, events, reader };
}

describe('native huddle shortcuts', () => {
  it('keeps native timing when a whole hold arrives together and ignores key repeats', () => {
    const { input, events, reader } = fixture();
    input.write('down 0\nready\ndown 120\ndown 480\nup 9');
    input.write('21\nup 922\n');
    reader.stop();
    assert.deepEqual(events, [
      ['ready', undefined, ''],
      ['down', 120],
      ['up', 921],
    ]);
  });

  it('cancels a held key when the desktop changes bindings or the helper exits', () => {
    const { input, events, reader } = fixture();
    input.write('ready Press <Shift><Control>space\ndown 100\ncancel\nready Ctrl+Shift+M\ndown 200\n');
    reader.lost();
    reader.lost();
    input.write('up 205\n');
    assert.deepEqual(events, [
      ['ready', undefined, 'Shift+Control+space'],
      ['down', 100],
      ['cancel'],
      ['ready', undefined, 'Ctrl+Shift+M'],
      ['down', 200],
      ['cancel'],
      ['failed'],
    ]);
  });

  it('reports a denied binding once and ignores late events after intentional teardown', async () => {
    const denied = fixture();
    denied.input.end();
    await new Promise<void>((resolve) => denied.input.once('end', resolve));
    denied.reader.lost();
    assert.deepEqual(denied.events, [['failed']]);
    const stopped = fixture();
    stopped.reader.stop();
    stopped.input.write('ready\ndown 50\n');
    stopped.reader.lost();
    assert.deepEqual(stopped.events, []);
  });
});
