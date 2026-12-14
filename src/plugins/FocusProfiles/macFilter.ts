import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MainCtx } from '$slick';
import { applySchedule, coerceState, type MacSelection } from './rules.ts';

export async function filterDirectory(executable: string, home: string): Promise<string | null> {
  const marker = path.resolve(path.dirname(executable), '../Extensions/FocusFilter.appex/Contents/Resources/group.txt');
  const group = await readFile(marker, 'utf8').catch(() => null);
  if (group === 'local') return path.join(home, 'Library/Application Support/Slick/FocusFilter');
  if (!group || !/^[A-Z0-9]{10}\.dev\.slick\.focus$/.test(group)) return null;
  return path.join(home, 'Library/Group Containers', group);
}

export async function publishProfiles(directory: string, stored: string | null) {
  const { profiles } = coerceState(JSON.parse(stored ?? 'null'));
  const data = JSON.stringify(profiles.map(({ id, name }) => ({ id, name })));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'profiles.json');
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, data, { mode: 0o600 });
  await rename(temp, file);
}

export async function readSelection(directory: string): Promise<MacSelection | null> {
  let data: string;
  try {
    data = await readFile(path.join(directory, 'active.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const { id, revision } = JSON.parse(data);
  if (typeof id !== 'string' || id.length > 64 || typeof revision !== 'string' || !revision || revision.length > 64)
    throw new Error('Invalid macOS Focus selection');
  return id ? { id, revision } : null;
}

export function createFocusSync(
  directory: string,
  ctx: Pick<MainCtx, 'emit' | 'log'> & { storage: Pick<MainCtx['storage'], 'read' | 'write'> },
) {
  let queue = Promise.resolve();
  let published = false;
  const reported = new Map<string, string>();
  const report = (what: string, error: unknown) => {
    if (reported.get(what) !== String(error)) ctx.log(what, error);
    reported.set(what, String(error));
  };

  // A failure here must not stop syncing: the directory may only appear once macOS creates the container.
  async function publish(stored: string | null) {
    try {
      await publishProfiles(directory, stored);
      published = true;
      reported.delete('could not share profiles with macOS Focus');
    } catch (error) {
      published = false;
      report('could not share profiles with macOS Focus', error);
    }
  }

  async function sync(expected?: unknown, edit?: unknown) {
    const raw = await ctx.storage.read('state');
    const stored = coerceState(JSON.parse(raw ?? 'null'));
    const selection = await readSelection(directory).then(
      (read) => {
        reported.delete('could not read macOS Focus');
        return read;
      },
      (error) => {
        report('could not read macOS Focus', error);
        return undefined;
      },
    );
    const current = applySchedule(stored, new Date(), selection);
    if (edit !== undefined && (typeof edit !== 'string' || typeof expected !== 'string'))
      throw new Error('Invalid profile edit');
    const conflict = expected !== undefined && expected !== JSON.stringify(current);
    const next = !conflict && typeof edit === 'string' ? coerceState(JSON.parse(edit)) : current;
    const json = JSON.stringify(next);
    let renamed = false;
    if (next !== stored && json !== raw) {
      if (!(await ctx.storage.write('state', json))) throw new Error('Could not save focus profiles');
      renamed =
        next.profiles.length !== stored.profiles.length ||
        next.profiles.some(({ id, name }, i) => id !== stored.profiles[i]?.id || name !== stored.profiles[i]?.name);
      ctx.emit('profiles-changed');
    }
    if (renamed || !published) await publish(json);
    return { json, conflict };
  }

  function run(expected?: unknown, edit?: unknown) {
    const result = queue.then(() => sync(expected, edit));
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  return { run, drain: () => queue, published: () => published };
}
