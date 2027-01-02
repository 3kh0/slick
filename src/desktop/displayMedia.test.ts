import assert from 'node:assert/strict';
import { it } from 'node:test';
import { keepDisplayMediaHandler, takeDisplayMedia } from './displayMedia.ts';

it("gives Slack its screen share handler back, with its options, after Slick's shares", () => {
  const live: unknown[][] = [];
  const session = { setDisplayMediaRequestHandler: (...args: unknown[]) => void live.push(args) };
  const [slack, newer, first, second] = Array.from({ length: 4 }, () => () => {});
  const options = { useSystemPicker: true };
  keepDisplayMediaHandler(session);
  session.setDisplayMediaRequestHandler(slack, options);

  const endFirst = takeDisplayMedia(first);
  assert.deepEqual(live.at(-1), [first]);
  const endSecond = takeDisplayMedia(second);
  endFirst();
  assert.deepEqual(live.at(-1), [second]);
  endSecond();
  assert.deepEqual(live.at(-1), [slack, options]);

  const end = takeDisplayMedia(first);
  session.setDisplayMediaRequestHandler(newer);
  assert.deepEqual(live.at(-1), [first]);
  end();
  assert.deepEqual(live.at(-1), [newer]);
});
