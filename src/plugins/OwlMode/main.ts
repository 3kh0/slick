import type { MainCtx, SlickMainPlugin } from '$slick';
import { serialQueue } from '../../shared/queue.ts';
import { id } from './meta.ts';
import type { Confessions } from './owl.ts';

// Reply keys can unmask a confession's author, so they live in encrypted storage.
const SECRET_KEY = 'confessions';
const MEMBER = /^[UW][A-Z0-9]+$/;
const CONFESSION = /^(?:demo-)?\d+$/;
const REPLY_KEY = /^[0-9a-f]{64}$/;

const queue = serialQueue();

async function load(ctx: MainCtx): Promise<Confessions> {
  const text = await ctx.secrets.read(SECRET_KEY);
  return text === null ? {} : (JSON.parse(text) as Confessions);
}

function change(ctx: MainCtx, member: unknown, confession: unknown, apply: (mine: Confessions[string]) => void) {
  if (typeof member !== 'string' || !MEMBER.test(member)) throw new Error('bad member id');
  if (typeof confession !== 'string' || !CONFESSION.test(confession)) throw new Error('bad confession id');
  return queue(async () => {
    const all = await load(ctx);
    const mine = { ...all[member] };
    apply(mine);
    const next = { ...all, [member]: mine };
    if (!(await ctx.secrets.write(SECRET_KEY, JSON.stringify(next)))) throw new Error('could not save');
    ctx.emit('confessions', next);
    return next;
  });
}

const plugin: SlickMainPlugin = {
  id,
  capabilities: ['secrets'],
  rpc: {
    load: (ctx) => load(ctx),
    save(ctx, args) {
      const [member, confession, key] = args;
      if (key !== null && (typeof key !== 'string' || !REPLY_KEY.test(key))) throw new Error('bad reply key');
      return change(ctx, member, confession, (mine) => (mine[confession as string] = { key }));
    },
    forget(ctx, args) {
      const [member, confession] = args;
      return change(ctx, member, confession, (mine) => delete mine[confession as string]);
    },
  },
};

export default plugin;
