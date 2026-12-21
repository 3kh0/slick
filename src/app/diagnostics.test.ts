import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport, redact, type ReportEnvironment, type ReportPlugin } from './diagnostics.ts';

const env: ReportEnvironment = {
  slick: '170 (build 1342), desktop loader 170',
  host: 'Slack: 4.47.69, Electron 38.2.0',
  os: 'macOS 15.6 (arm64)',
  locale: 'en-AU',
  paused: false,
  safeMode: false,
  accountLog: [
    '{"timestamp":"2026-12-13T03:00:03.000Z","event":"account","details":{"action":"switch","stage":"start"}}',
  ],
};

const plugins: ReportPlugin[] = [
  {
    id: 'LocalTime',
    enabled: true,
    user: false,
    startError: null,
    settings: {
      format: { type: 'select', label: 'Format', default: '12h', options: [] },
      seconds: { type: 'boolean', label: 'Seconds', default: false },
      zone: { type: 'text', label: 'Zone', default: '' },
    },
    values: { enabled: true, format: '24h', seconds: false, zone: 'secret text' },
  },
  {
    id: 'BetterHuddles',
    enabled: true,
    user: false,
    startError: 'TypeError: bad call in /Users/jane/x.js',
    settings: {},
    values: { enabled: true },
  },
  { id: 'Snappy', enabled: false, user: false, startError: null, settings: {}, values: { enabled: false } },
  {
    id: 'MyPrivatePlugin',
    enabled: true,
    user: true,
    startError: 'boom',
    settings: { level: { type: 'number', label: 'Level', default: 1 } },
    values: { enabled: true, level: 5 },
  },
];

test('redact strips tokens, emails, paths, IDs and workspace hosts', () => {
  const out = redact(
    'xoxc-123-abc jane@example.com /Users/jane/Library C:\\Users\\jane\\AppData C0123ABCD9 U0ABC12345 ' +
      'https://acme.slack.com/archives?token=abc https://app.slack.com/client CANNOTREAD',
  );
  assert.equal(
    out,
    '<token> <email> ~/Library ~\\AppData <channel> <user> ' +
      'https://<workspace>.slack.com/archives?<query> https://app.slack.com/client CANNOTREAD',
  );
});

test('redact covers encoded, escaped and non-http forms', () => {
  const cases: [string, string][] = [
    ['d=xoxd-abc123%2Fghij%2Bqrs%3D%3D;', 'd=<token>;'],
    ['wss://wss-primary.slack.com/?ticket=abc123', 'wss://wss-primary.slack.com/?<query>'],
    ['C:\\Users\\Jane Doe\\AppData', '~\\AppData'],
    ['"C:\\\\Users\\\\jane\\\\AppData"', '"~\\\\AppData"'],
    ['/var/home/jane/.config', '~/.config'],
    ['messages_C0123ABCD9 and C0123ABCD9_1700000000.1', 'messages_<channel> and <channel>_1700000000.1'],
    ['jane%40example.com', '<email>'],
    ['acme.slack-gov.com', '<workspace>.slack.com'],
    ['password=hunter2 token=abc.def', 'password=<redacted> token=<redacted>'],
    ['skipRenderingForHiddenRows ghostElementRenderer', 'skipRenderingForHiddenRows ghostElementRenderer'],
    ['sk-abcdefghijklmnop1234 ghp_abcdefghijklmnop1234', '<token> <token>'],
  ];
  for (const [input, expected] of cases) assert.equal(redact(input), expected, input);
});

test('summary shows safe values only and hides user plugin names', () => {
  const report = buildReport('summary', env, plugins);
  assert.match(report, /- Plugins: 2 of 3 on, 1 user plugin/);
  assert.match(report, /- Failed to start: BetterHuddles, 1 user plugin/);
  assert.match(report, /- LocalTime: format = "24h"$/m);
  assert.doesNotMatch(report, /MyPrivatePlugin|secret text|zone|TypeError|Account switcher/);
});

test('full marks free-form settings changed and redacts errors', () => {
  const report = buildReport('full', env, plugins);
  assert.match(report, /- LocalTime: format = "24h", zone = changed/);
  assert.match(report, /- BetterHuddles: TypeError: bad call in ~\/x\.js/);
  assert.match(report, /- A user plugin: boom/);
  assert.match(report, /account action=switch stage=start/);
  assert.doesNotMatch(report, /MyPrivatePlugin|secret text|<details>/);
});

test('diagnostics include runtime patch errors and waiting components', () => {
  const degraded: ReportPlugin[] = [
    {
      id: 'ChatTabs',
      enabled: true,
      user: false,
      startError: null,
      runtimeError: 'Component patch for "Tabs" failed: bad /Users/jane/x.js',
      staleComponents: ['EmojiMenuTrigger'],
      settings: {},
      values: { enabled: true },
    },
  ];
  const summary = buildReport('summary', env, degraded);
  assert.match(summary, /- Patch errors: ChatTabs/);
  assert.doesNotMatch(summary, /\/Users\/jane/);

  const full = buildReport('full', env, degraded);
  assert.match(full, /Patch errors:\n- ChatTabs: Component patch for "Tabs" failed: bad ~\/x\.js/);
  assert.match(full, /Waiting for components:\n- ChatTabs: EmojiMenuTrigger/);
});
