import assert from 'node:assert/strict';
import test from 'node:test';
import { appWideReason, defaultWorkspaces, HACK_CLUB_WORKSPACE } from '../shared/pluginWorkspaces.ts';
import { PLUGIN_CATEGORIES } from '../shared/settings.ts';
import { PLUGINS } from './names.generated.ts';

test('every plugin is filed under a Preferences category', async () => {
  for (const id of PLUGINS) {
    const meta = await import(`./${id}/meta.ts`);
    assert.ok(Object.hasOwn(PLUGIN_CATEGORIES, meta.category), `${id}/meta.ts needs a category from PLUGIN_CATEGORIES`);
  }
});

test('every Hack Club Specialities plugin defaults to the Hack Club workspace', async () => {
  for (const id of PLUGINS) {
    const meta = await import(`./${id}/meta.ts`);
    if (meta.category === 'hackclub') {
      assert.equal(appWideReason(id), undefined, `${id} should not be marked app-wide`);
      assert.deepEqual(defaultWorkspaces(id), [HACK_CLUB_WORKSPACE], `${id} should default to ${HACK_CLUB_WORKSPACE}`);
    }
  }
});
