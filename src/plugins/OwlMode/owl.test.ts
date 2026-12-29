import assert from 'node:assert/strict';
import test from 'node:test';
import { parseConfirmation, parseSaved, savedId, themeClass } from './owl.ts';

const OWL = 'A0C5L27PB9P';
const DEMO = 'A0CDBA8FXDL';
const KEY = 'ab'.repeat(32);
const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } });

test('saved ids keep owl and demo confessions apart', () => {
  assert.equal(savedId(OWL, '12'), '12');
  assert.equal(savedId(DEMO, '12'), 'demo-12');
  assert.deepEqual(parseSaved('12'), { app: OWL, demo: false, label: '#12' });
  assert.deepEqual(parseSaved('demo-12'), { app: DEMO, demo: true, label: 'demo #12' });
  assert.equal(themeClass('demo'), ' slick-owl-demo');
});

test('reads the reply key from an owl confirmation', () => {
  const blocks = [section('Confession #7 sent'), section(`Your private reply key:\n${KEY}`)];
  assert.deepEqual(parseConfirmation(blocks, OWL), { id: '7', replyKey: KEY });
});

test('reads an account hash confirmation', () => {
  const blocks = [section('Post #7: you are recognized through its salted hash')];
  assert.deepEqual(parseConfirmation(blocks, DEMO), { id: 'demo-7', replyKey: null });
});

test('ignores other owl messages', () => {
  assert.equal(parseConfirmation([section('Confession #7 was rejected')], OWL), undefined);
  assert.equal(parseConfirmation(undefined, OWL), undefined);
});
