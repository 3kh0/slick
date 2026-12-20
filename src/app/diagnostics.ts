import type { Setting, SettingsSchema } from '../shared/settings.ts';
import type { DesktopDiagnostics, SlickBridge } from './bridge.ts';
import type { ConfigStore } from './configStore.ts';
import type { PluginManager } from './pluginManager.ts';

export type ReportKind = 'summary' | 'full';

export type ReportEnvironment = {
  slick: string;
  host: string;
  os: string;
  locale: string;
  paused: boolean;
  safeMode: boolean;
  accountLog?: string[];
};

export type ReportPlugin = {
  id: string;
  enabled: boolean;
  user: boolean;
  startError: string | null;
  runtimeError?: string | null;
  staleComponents?: string[];
  settings: SettingsSchema;
  values: Record<string, unknown>;
};

// Only these types can't hold free text, so only their values are ever exported.
const VALUE_TYPES = new Set<Setting['type']>(['boolean', 'number', 'select', 'color']);
const KEPT_SLACK_HOSTS = new Set([
  'app',
  'api',
  'edgeapi',
  'files',
  'www',
  'status',
  'wss-primary',
  'wss-backup',
  'slackb',
]);
const ID = (prefix: string) =>
  new RegExp(`(?<![A-Za-z0-9])[${prefix}](?=[A-Z0-9]*\\d)[A-Z0-9]{8,}(?![A-Za-z0-9])`, 'g');

const REDACTIONS: [RegExp, string | ((match: string, ...groups: string[]) => string)][] = [
  [/\bxox[a-z]-[A-Za-z0-9%._/+=-]+/g, '<token>'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 <token>'],
  [/\b(?:sk-|sk_|pk_|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{16,}/g, '<token>'],
  [/\bAIza[0-9A-Za-z_-]{35}/g, '<token>'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9._-]+/g, '<token>'],
  [/\b(token|secret|password|passwd|auth|key|ticket)=[^\s&'"]+/gi, '$1=<redacted>'],
  [/[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>'],
  [/([a-z][a-z0-9+.-]*:\/\/[^\s?#'"]+)[?#][^\s'"]*/gi, '$1?<query>'],
  [
    /\b([a-z0-9-]+)\.(enterprise\.)?slack(-gov)?\.com\b/gi,
    (match, host: string) => (KEPT_SLACK_HOSTS.has(host.toLowerCase()) ? match : '<workspace>.slack.com'),
  ],
  [/(?<![\w.-])(?:\/Users\/|(?:\/var)?\/home\/)[^/\s'"]+/g, '~'],
  [/\b[A-Za-z]:\\{1,2}(?:Users|Documents and Settings)\\{1,2}[^\\\n'"]+/gi, '~'],
  [ID('CGD'), '<channel>'],
  [ID('UW'), '<user>'],
  [ID('TE'), '<workspace>'],
  [ID('FB'), '<id>'],
  [/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, '<token>'],
];

export function redact(text: string): string {
  let out = text;
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement as string);
  return out;
}

function stamp(timestamp: unknown): string {
  const date = new Date(String(timestamp));
  if (Number.isNaN(date.getTime())) return String(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':')}`;
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function changedSettings(plugin: ReportPlugin, kind: ReportKind): string[] {
  const parts: string[] = [];
  for (const [key, setting] of Object.entries(plugin.settings)) {
    const value = plugin.values[key];
    if (value === undefined || sameValue(value, setting.default)) continue;
    if (VALUE_TYPES.has(setting.type)) parts.push(`${key} = ${JSON.stringify(value)}`);
    else if (kind === 'full') parts.push(`${key} = changed`);
  }
  return parts;
}

function formatAccountLine(line: string): string {
  try {
    const { timestamp, event, details } = JSON.parse(line);
    const pairs = Object.entries(details ?? {}).map(([key, value]) => `${key}=${String(value)}`);
    return [stamp(timestamp), String(event), ...pairs].join(' ');
  } catch {
    return line;
  }
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function buildReport(kind: ReportKind, env: ReportEnvironment, plugins: ReportPlugin[]): string {
  const builtins = plugins.filter((plugin) => !plugin.user);
  const users = plugins.filter((plugin) => plugin.user);
  const enabled = builtins.filter((plugin) => plugin.enabled);
  const failed = plugins.filter((plugin) => plugin.enabled && plugin.startError);
  const failedUsers = failed.filter((plugin) => plugin.user).length;
  const runtimeFailed = plugins.filter((plugin) => plugin.enabled && plugin.runtimeError);
  const runtimeFailedUsers = runtimeFailed.filter((plugin) => plugin.user).length;
  const stale = plugins.filter((plugin) => plugin.enabled && (plugin.staleComponents?.length ?? 0) > 0);

  const pluginLine = `${enabled.length} of ${builtins.length} on${users.length ? `, ${plural(users.length, 'user plugin')}` : ''}`;
  const lines = [
    kind === 'summary'
      ? '**Slick diagnostics (summary)**'
      : '**Slick diagnostics (full)**. Share privately. Tokens, emails, paths and IDs are redacted.',
    '',
    `- Slick: ${env.slick}`,
    `- ${env.host}`,
    `- OS: ${env.os}, locale ${env.locale}`,
    `- Plugins: ${pluginLine}`,
  ];

  if (kind === 'summary') {
    const names = failed.filter((plugin) => !plugin.user).map((plugin) => plugin.id);
    if (failedUsers) names.push(plural(failedUsers, 'user plugin'));
    if (names.length) lines.push(`- Failed to start: ${names.join(', ')}`);
    const runtimeNames = runtimeFailed.filter((plugin) => !plugin.user).map((plugin) => plugin.id);
    if (runtimeFailedUsers) runtimeNames.push(plural(runtimeFailedUsers, 'user plugin'));
    if (runtimeNames.length) lines.push(`- Patch errors: ${runtimeNames.join(', ')}`);
  } else {
    lines.push(`- Slick paused: ${env.paused ? 'yes' : 'no'} · Safe mode: ${env.safeMode ? 'yes' : 'no'}`);
    if (failed.length) {
      lines.push('', 'Failed to start:');
      for (const plugin of failed) {
        lines.push(`- ${plugin.user ? 'A user plugin' : plugin.id}: ${redact(plugin.startError ?? '')}`);
      }
    }
    if (runtimeFailed.length) {
      lines.push('', 'Patch errors:');
      for (const plugin of runtimeFailed) {
        lines.push(`- ${plugin.user ? 'A user plugin' : plugin.id}: ${redact(plugin.runtimeError ?? '')}`);
      }
    }
    if (stale.length) {
      lines.push('', 'Waiting for components:');
      for (const plugin of stale) {
        lines.push(`- ${plugin.user ? 'A user plugin' : plugin.id}: ${plugin.staleComponents!.join(', ')}`);
      }
    }
  }

  lines.push('', `Enabled: ${enabled.map((plugin) => plugin.id).join(', ') || 'none'}`);

  const settings = enabled
    .map((plugin) => [plugin.id, changedSettings(plugin, kind)] as const)
    .filter(([, parts]) => parts.length);
  lines.push('', kind === 'summary' ? 'Changed settings:' : 'Settings (changed only):');
  if (settings.length) for (const [id, parts] of settings) lines.push(`- ${id}: ${parts.join(', ')}`);
  else lines.push('- none');

  if (kind === 'full' && env.accountLog) {
    lines.push('', `Account switcher log (last ${env.accountLog.length}):`, '```');
    for (const line of env.accountLog) lines.push(redact(formatAccountLine(line)));
    if (!env.accountLog.length) lines.push('none');
    lines.push('```');
  }

  return lines.join('\n');
}

const LOADER_LABELS: Record<SlickBridge['loader'], string> = {
  electron: 'desktop loader',
  extension: 'extension',
  userscript: 'userscript',
};

const OS_NAMES: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
const ARCH_NAMES: Record<string, string> = { 'x86-64': 'x86_64', 'x86-32': 'x86', 'arm-64': 'arm64', 'arm-32': 'arm' };

type UserAgentData = {
  platform?: string;
  getHighEntropyValues?(hints: string[]): Promise<{
    platformVersion?: string;
    architecture?: string;
    bitness?: string;
    fullVersionList?: { brand: string; version: string }[];
  }>;
};

async function browserInfo(): Promise<{ browser: string; os: string }> {
  const ua = navigator.userAgent;
  const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  if (data?.getHighEntropyValues) {
    try {
      const values = await data.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'fullVersionList']);
      const brands = (values.fullVersionList ?? []).filter((entry) => !/not.?a.?brand/i.test(entry.brand));
      const brand = brands.find((entry) => entry.brand !== 'Chromium') ?? brands[0];
      const arch = ARCH_NAMES[`${values.architecture}-${values.bitness}`] ?? values.architecture;
      let platform = `${data.platform || 'unknown'} ${values.platformVersion ?? ''}`.trim();
      if (data.platform === 'Windows')
        platform = Number.parseInt(values.platformVersion ?? '', 10) >= 13 ? 'Windows 11' : 'Windows 10';
      if (data.platform === 'Linux') platform = 'Linux';
      return {
        browser: brand ? `${brand.brand.replace(/^Google /, '')} ${brand.version}` : 'Chromium',
        os: platform + (arch ? ` (${arch})` : ''),
      };
    } catch {}
  }
  const firefox = /Firefox\/([\d.]+)/.exec(ua);
  const os = /Windows NT [\d.]+|Mac OS X [\d_.]+|Android [\d.]+|CrOS|Linux/.exec(ua)?.[0]?.replace(/_/g, '.');
  return { browser: firefox ? `Firefox ${firefox[1]}` : 'unknown', os: os ?? 'unknown' };
}

export async function collectEnvironment(bridge: SlickBridge, config: ConfigStore): Promise<ReportEnvironment> {
  const version = typeof __SLICK_VERSION__ === 'string' ? __SLICK_VERSION__ : 'dev';
  const build = typeof __SLICK_BUILD__ === 'number' ? __SLICK_BUILD__ : 0;
  const loader = `${LOADER_LABELS[bridge.loader] ?? bridge.loader} ${bridge.loaderVersion}`;
  const base = {
    slick: `${version} (build ${build}), ${loader}`,
    locale: navigator.language || 'unknown',
    paused: !config.globallyEnabled,
    safeMode: bridge.safeMode,
  };

  let desktop: DesktopDiagnostics | null = null;
  try {
    desktop = (await bridge.getDiagnostics?.()) ?? null;
  } catch {}
  if (desktop) {
    const os = OS_NAMES[desktop.platform] ?? desktop.platform;
    let osVersion = desktop.platform === 'linux' ? desktop.osRelease : desktop.osVersion;
    if (desktop.platform === 'win32' && Number(osVersion.split('.')[2]) >= 22000) osVersion = `11 (${osVersion})`;
    const install = desktop.installKind ? ` (${desktop.installKind})` : '';
    return {
      ...base,
      host: `Slack: ${desktop.slackVersion || 'unknown'}${install}, bundled Electron ${desktop.slackElectron || 'unknown'}, running on Electron ${desktop.electron}`,
      os: `${os} ${osVersion} (${desktop.arch})`,
      accountLog: desktop.accountLog,
    };
  }

  if (bridge.loader === 'electron') return { ...base, host: 'Slack desktop (details unavailable)', os: 'unknown' };
  const { browser, os } = await browserInfo();
  return { ...base, host: `Browser: ${browser}`, os };
}

export function collectPlugins(manager: PluginManager, config: ConfigStore): ReportPlugin[] {
  return manager.info().map((info) => ({
    id: info.id,
    enabled: info.enabled,
    user: info.user,
    startError: info.startError,
    runtimeError: info.runtimeError,
    staleComponents: info.staleComponents,
    settings: info.settings ?? {},
    values: config.settingsFor(info.id),
  }));
}

export async function diagnosticsReport(
  kind: ReportKind,
  bridge: SlickBridge,
  manager: PluginManager,
  config: ConfigStore,
): Promise<string> {
  const env = await collectEnvironment(bridge, config);
  return buildReport(kind, env, collectPlugins(manager, config));
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}
  const focused = document.activeElement as HTMLElement | null;
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    focused?.focus?.();
  }
}
