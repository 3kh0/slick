import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typingExports } from './typing.ts';

test('typing plugins share searches for loaded and late Slack functions', async () => {
  const late = Promise.withResolvers<unknown>();
  let scans = 0;
  function getPrefCompliantMemberName() {
    return 'test';
  }
  class I18n {
    t(text: string) {
      return text;
    }
  }
  const wait = <T>(matches: (exp: unknown) => boolean): Promise<T> => {
    scans++;
    if (matches(getPrefCompliantMemberName)) return Promise.resolve(getPrefCompliantMemberName as T);
    assert.ok(matches(I18n));
    return late.promise as Promise<T>;
  };
  const first = typingExports(wait);
  const second = typingExports(wait);
  assert.equal(scans, 2);
  assert.equal(await first.nameOf, getPrefCompliantMemberName);
  assert.equal(first.i18n, second.i18n);
  late.resolve(I18n);
  assert.equal(await second.i18n, I18n);
  assert.equal(typingExports(wait), first);
  assert.equal(scans, 2);
});
