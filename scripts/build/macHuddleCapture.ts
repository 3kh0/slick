import { execFileSync } from 'node:child_process';
import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { DIST_DESKTOP, ROOT } from '../lib/paths.ts';

export function buildHuddleCapture() {
  if (process.platform !== 'darwin') return;
  const include = path.resolve(process.execPath, '../../include/node');
  if (!existsSync(path.join(include, 'node_api.h')))
    throw Error('Building HuddleCapture needs the headers included with Node.js');
  const target = path.join(DIST_DESKTOP, 'HuddleCapture.node');
  const temp = target + '.tmp';
  execFileSync(
    'xcrun',
    [
      'clang',
      '-O2',
      '-fobjc-arc',
      '-bundle',
      '-undefined',
      'dynamic_lookup',
      '-mmacosx-version-min=15.2',
      '-arch',
      'arm64',
      '-arch',
      'x86_64',
      '-I',
      include,
      '-framework',
      'ScreenCaptureKit',
      '-framework',
      'CoreAudio',
      '-framework',
      'CoreMedia',
      '-framework',
      'CoreGraphics',
      '-framework',
      'Foundation',
      '-framework',
      'AppKit',
      path.join(ROOT, 'packaging/mac/HuddleCapture.m'),
      '-o',
      temp,
    ],
    { stdio: 'inherit' },
  );
  renameSync(temp, target);
}
