import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { backgroundImageBlob, coverCrop, createBackgroundLibrary, fitWithin } from '../../media/backgroundImages.ts';

describe('camera background sources', () => {
  it('decodes the bundled image and uploads locally, without accepting arbitrary remote images', async (t) => {
    const request = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
    for (const type of ['image/webp', 'image/jpeg']) {
      const blob = await backgroundImageBlob(`data:${type};base64,AQID`);
      assert.equal(blob.type, type);
      assert.deepEqual([...(await blob.bytes())], [1, 2, 3]);
    }
    await assert.rejects(backgroundImageBlob('https://a.slack-edge.com.example.com/other.jpg'));
    assert.equal(request.mock.callCount(), 0);
  });

  it('loads a Slack preset without credentials or a referrer and rejects failed downloads', async (t) => {
    const url = 'https://a.slack-edge.com/bv1-13/office-landscape-8beb3e5.jpg';
    const request = t.mock.method(globalThis, 'fetch', async () => new Response('landscape'));
    assert.equal(await (await backgroundImageBlob(url)).text(), 'landscape');
    const [source, options] = request.mock.calls[0].arguments;
    assert.equal(source, url);
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.referrerPolicy, 'no-referrer');
    request.mock.mockImplementation(async () => new Response(null, { status: 404 }));
    await assert.rejects(backgroundImageBlob(url), /404/);
  });
});

function memoryStorage(initial: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    entries: async <T>(prefix: string) =>
      new Map([...values].filter(([key]) => key.startsWith(prefix)) as [string, T][]),
    set: async (key: string, value: unknown) => (values.set(key, value), true),
    delete: async (key: string) => values.delete(key),
  };
}

describe('background image sizing', () => {
  it('scales down to fit, never up, keeping the shape', () => {
    assert.deepEqual(fitWithin(4000, 3000, 1280, 1280), { width: 1280, height: 960 });
    assert.deepEqual(fitWithin(800, 600, 1280, 1280), { width: 800, height: 600 });
  });

  it('crops the middle of an image to cover another shape', () => {
    assert.deepEqual(coverCrop(1600, 900, 640, 480), { x: 200, y: 0, width: 1200, height: 900 });
    assert.deepEqual(coverCrop(900, 1600, 1280, 720), { x: 0, y: 546.875, width: 900, height: 506.25 });
  });
});

describe('background library', () => {
  it('loads stored images oldest first, skipping anything that is not an image', async () => {
    const storage = memoryStorage({
      'background:b': { url: 'data:image/jpeg;base64,BB', addedAt: 2 },
      'background:a': { url: 'data:image/jpeg;base64,AA', addedAt: 1 },
      'background:bad': { url: 'https://example.com/tracker.png', addedAt: 0 },
      other: { url: 'data:image/jpeg;base64,CC' },
    });
    const library = createBackgroundLibrary(storage);
    await library.load();
    assert.deepEqual(
      library.images.get().map((image) => image.id),
      ['a', 'b'],
    );
    await library.remove('a');
    assert.deepEqual(
      library.images.get().map((image) => image.id),
      ['b'],
    );
    assert.equal(storage.values.has('background:a'), false);
  });
});
