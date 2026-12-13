import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customSoundUrl } from './sounds.ts';

test('customSoundUrl: keeps the extension, escapes the path', () => {
  assert.equal(
    customSoundUrl('/Users/me/My Sounds/ding.wav'),
    'slick-custom-sounds://current/sound.wav?p=%2FUsers%2Fme%2FMy%20Sounds%2Fding.wav',
  );
  // No extension falls back to mp3, which the main half corrects by sniffing.
  assert.ok(customSoundUrl('/tmp/sound').startsWith('slick-custom-sounds://current/sound.mp3?'));
});
