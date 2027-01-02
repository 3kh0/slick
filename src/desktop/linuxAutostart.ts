import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SLACK_ENTRIES = ['slack.desktop', 'slack_slack.desktop'];
const SLICK_ENTRIES = ['dev.slick.byoe.desktop', 'dev.slick.Slick.desktop'];

type Env = Record<string, string | undefined>;

export function installedSlickEntry(env: Env = process.env): string | undefined {
  const dataDirs = [
    env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'),
    ...(env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean),
  ];
  return dataDirs
    .flatMap((dir) => SLICK_ENTRIES.map((name) => path.join(dir, 'applications', name)))
    .find((file) => fs.existsSync(file));
}

export function autostartEntry(executable: string): string {
  const quoted = executable
    .replace(/[\\"`$]/g, '\\$&')
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '%%');
  return `[Desktop Entry]\nType=Application\nName=Slick\nExec="${quoted}"\nTerminal=false\n`;
}

// Slack's "Launch app on login" symlinks its own .desktop file into the autostart folder.
export function redirectSlackAutostart(nodeFs: typeof fs, env: Env = process.env, execPath = process.execPath): void {
  const symlinkSync = nodeFs.symlinkSync;
  nodeFs.symlinkSync = ((target: fs.PathLike, link: fs.PathLike, type?: fs.symlink.Type | null) => {
    const file = String(link);
    const ours =
      path.basename(file) === 'slack.desktop' &&
      path.basename(path.dirname(file)) === 'autostart' &&
      SLACK_ENTRIES.includes(path.basename(String(target)));
    if (!ours) return symlinkSync(target, link, type);
    const installed = env.APPIMAGE ? undefined : installedSlickEntry(env);
    if (installed) return symlinkSync(installed, link);
    nodeFs.writeFileSync(file, autostartEntry(env.APPIMAGE || execPath), { flag: 'wx' });
  }) as typeof fs.symlinkSync;
}
