import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createThunkPatches } from '../../app/slack/thunkPatches.ts';
import { flipUploads } from './upload.ts';

function fixture(flip: (file: File) => Promise<File>) {
  const patches = createThunkPatches();
  const uploaded: string[] = [];
  const isImage = (file: unknown): file is File => file instanceof File && file.type === 'image/png';
  patches.patch('addAndUploadPendingFile', flipUploads(isImage, flip));
  const upload = patches.wrapCreator(
    Object.assign(
      ({ file }: { file: File }) =>
        () => {
          uploaded.push(file.name);
          return { pendingFileId: file.name };
        },
      { meta: { name: 'addAndUploadPendingFile' } },
    ),
  );
  const dispatch = (action: any): any => (typeof action === 'function' ? action(dispatch) : action);
  return { upload, dispatch, uploaded };
}

const png = (name: string) => new File([], name, { type: 'image/png' });
const pdf = (name: string) => new File([], name, { type: 'application/pdf' });

test('uploads other files untouched and synchronously', () => {
  const { upload, dispatch, uploaded } = fixture(async () => assert.fail('should not flip'));
  assert.deepEqual(dispatch(upload({ file: pdf('a.pdf') })), { pendingFileId: 'a.pdf' });
  assert.deepEqual(uploaded, ['a.pdf']);
});

test('uploads the flipped image in place of the original', async () => {
  const { upload, dispatch, uploaded } = fixture(async (file) => new File([], `flipped-${file.name}`));
  assert.deepEqual(await dispatch(upload({ file: png('a.png') })), { pendingFileId: 'flipped-a.png' });
  assert.deepEqual(uploaded, ['flipped-a.png']);
});

test('keeps the order of files added while an image is flipping', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { upload, dispatch, uploaded } = fixture(async (file) => {
    await gate;
    return new File([], `flipped-${file.name}`);
  });
  const first = dispatch(upload({ file: png('a.png') }));
  const second = dispatch(upload({ file: pdf('b.pdf') }));
  assert.deepEqual(uploaded, []);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(uploaded, ['flipped-a.png', 'b.pdf']);
  dispatch(upload({ file: pdf('c.pdf') }));
  assert.deepEqual(uploaded, ['flipped-a.png', 'b.pdf', 'c.pdf']);
});
