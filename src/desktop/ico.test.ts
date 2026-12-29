import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeIco, ownsIcon } from './ico.ts';

test('encodeIco points each entry at its image', () => {
  const ico = encodeIco([
    { size: 16, png: Buffer.from('small') },
    { size: 256, png: Buffer.from('large!') },
  ]);
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 2]);
  assert.equal(ico.readUInt8(6), 16);
  assert.equal(ico.readUInt8(22), 0);
  const image = (entry: number) => {
    const start = ico.readUInt32LE(entry + 12);
    return ico.subarray(start, start + ico.readUInt32LE(entry + 8)).toString();
  };
  assert.equal(image(6), 'small');
  assert.equal(image(22), 'large!');
});

test('ownsIcon leaves icons the user picked alone', () => {
  const exe = 'C:\\Slick\\Slick.exe';
  const dir = 'C:\\Users\\me\\Slick\\slick\\shortcut-icons';
  assert.equal(ownsIcon('', exe, dir), true);
  assert.equal(ownsIcon(exe, exe, dir, 1), false);
  assert.equal(ownsIcon(`${dir}\\my-icon.ico`, exe, dir), false);
  assert.equal(ownsIcon('c:\\slick\\slick.exe', exe, dir), true);
  assert.equal(ownsIcon(`${dir}\\abcdef1234567890.ico`, exe, dir), true);
  assert.equal(ownsIcon('C:\\Users\\me\\Pictures\\cat.ico', exe, dir), false);
});
