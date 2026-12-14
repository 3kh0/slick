import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIST, ROOT } from '../lib/paths.ts';

const source = path.join(ROOT, 'packaging/mac/FocusFilter');
const work = path.join(DIST, 'focus-filter');
const appGroupKey = 'com.apple.security.application-groups';

function run(command: string, ...args: string[]) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

function addEntitlement(file: string, key: string, value: string) {
  run('/usr/libexec/PlistBuddy', '-c', `Add :${key} array`, '-c', `Add :${key}:0 string ${value}`, file);
}

export function prepareFocusFilter(identity: string | null, hostEntitlements: string, arch: string) {
  if (!identity && !process.env.CI) {
    try {
      execFileSync('xcrun', ['--find', 'appintentsmetadataprocessor'], { stdio: 'ignore' });
    } catch {
      console.warn('[build:package] Xcode unavailable, skipping the macOS Focus filter');
      return;
    }
  }
  const team = process.env.APPLE_TEAM_ID?.trim() || identity?.match(/\(([A-Z0-9]{10})\)$/)?.[1];
  if (identity && !team?.match(/^[A-Z0-9]{10}$/)) throw new Error('Set APPLE_TEAM_ID for the Focus filter');
  const group = identity ? `${team}.dev.slick.focus` : 'local';
  mkdirSync(work, { recursive: true });
  const entitlements = path.join(work, 'app.plist');
  const extension = path.join(work, 'extension.plist');
  copyFileSync(hostEntitlements, entitlements);
  copyFileSync(path.join(source, 'entitlements.plist'), extension);
  if (identity) {
    addEntitlement(entitlements, appGroupKey, group);
    addEntitlement(extension, appGroupKey, group);
  } else {
    // Ad-hoc signatures have no Team ID for an App Group.
    addEntitlement(
      extension,
      'com.apple.security.temporary-exception.files.home-relative-path.read-write',
      '/Library/Application Support/Slick/FocusFilter/',
    );
  }

  return {
    entitlements,
    install(app: string) {
      const bundle = path.join(app, 'Contents/Extensions/FocusFilter.appex');
      const info = path.join(bundle, 'Contents/Info.plist');
      const resources = path.join(bundle, 'Contents/Resources');
      const binary = path.join(bundle, 'Contents/MacOS/FocusFilter');
      mkdirSync(path.dirname(binary), { recursive: true });
      mkdirSync(resources, { recursive: true });
      copyFileSync(path.join(source, 'Info.plist'), info);
      for (const key of ['CFBundleVersion', 'CFBundleShortVersionString']) {
        const value = run('plutil', '-extract', key, 'raw', path.join(app, 'Contents/Info.plist'));
        run('plutil', '-insert', key, '-string', value, info);
      }
      writeFileSync(path.join(resources, 'group.txt'), group);
      compile(arch, binary, resources);
      const signing = identity ? ['--timestamp', '--sign', `Developer ID Application: ${identity}`] : ['--sign', '-'];
      if (identity && process.env.CSC_KEYCHAIN) signing.push('--keychain', process.env.CSC_KEYCHAIN);
      run('codesign', '--force', '--options', 'runtime', ...signing, '--entitlements', extension, bundle);
    },
  };
}

function compile(arch: string, binary: string, resources: string) {
  const toolchain = path.resolve(run('xcrun', '--find', 'swiftc'), '../../..');
  const sdk = run('xcrun', '--sdk', 'macosx', '--show-sdk-path');
  const version = run('xcodebuild', '-version').split('Build version ')[1];
  const triple = `${arch === 'x64' ? 'x86_64' : 'arm64'}-apple-macosx13.0`;
  const swift = path.join(source, 'FocusFilter.swift');
  const protocols = path.join(work, 'protocols.json');
  const definitions = path.join(toolchain, 'usr/share/swift/SwiftConstantValues/AppIntents.json');
  const values = path.join(work, 'FocusFilter.swiftconstvalues');
  const input = existsSync(definitions)
    ? JSON.parse(readFileSync(definitions, 'utf8'))
    : ['AppIntent', 'AppEntity', 'EntityQuery'];
  writeFileSync(protocols, JSON.stringify(input.constValueProtocols ?? input));
  // ExtensionKit needs Foundation's entry point even with a Swift @main.
  run(
    'xcrun',
    'swiftc',
    '-sdk',
    sdk,
    '-target',
    triple,
    '-parse-as-library',
    '-application-extension',
    '-Xlinker',
    '-e',
    '-Xlinker',
    '_NSExtensionMain',
    '-module-name',
    'FocusFilter',
    '-O',
    '-whole-module-optimization',
    '-Xfrontend',
    '-const-gather-protocols-file',
    '-Xfrontend',
    protocols,
    '-emit-const-values-path',
    values,
    swift,
    '-o',
    binary,
  );
  const sources = path.join(work, 'sources');
  const constants = path.join(work, 'values');
  writeFileSync(sources, swift + '\n');
  writeFileSync(constants, values + '\n');
  const processor = run('xcrun', '--find', 'appintentsmetadataprocessor');
  const help = spawnSync(processor, ['--help'], { encoding: 'utf8' });
  const legacy = (help.stdout + help.stderr).includes('--binary-file')
    ? [
        '--bundle-identifier',
        'dev.slick.byoe.handoff.FocusFilter',
        '--binary-file',
        binary,
        '--compile-time-extraction',
      ]
    : [];
  run(
    processor,
    '--output',
    resources,
    '--toolchain-dir',
    toolchain,
    '--module-name',
    'FocusFilter',
    '--sdk-root',
    sdk,
    '--xcode-version',
    version,
    '--platform-family',
    'macOS',
    '--deployment-target',
    '13.0',
    '--target-triple',
    triple,
    '--source-file-list',
    sources,
    '--swift-const-vals-list',
    constants,
    ...legacy,
    '--force',
  );
  const metadata = readFileSync(path.join(resources, 'Metadata.appintents/extract.actionsdata'), 'utf8');
  const filter = JSON.parse(metadata).actions?.SlickFocusFilter;
  const profile = filter?.parameters?.find((parameter: { name?: string }) => parameter.name === 'profile');
  if (!metadata.includes('com.apple.link.systemProtocol.FocusConfiguration') || !profile?.dynamicOptionsSupport)
    throw new Error('Missing Focus filter or profile options in App Intents metadata');
}
