import type { SlackMember } from '$slick';

type Aliases = string[];
type GetMember = (id: string) => Promise<SlackMember | undefined>;
const MEMBER_ID = /^[UW][A-Z0-9]+$/;

export class IgnoredSenders {
  private ids = new Set<string>();
  private readonly aliases = new Map<string, Aliases | Promise<Aliases>>();

  private readonly getMember: GetMember;

  constructor(getMember: GetMember) {
    this.getMember = getMember;
  }

  set(ids: Set<string>) {
    this.ids = ids;
    for (const id of this.aliases.keys()) if (!ids.has(id)) this.aliases.delete(id);
    for (const id of ids) if (MEMBER_ID.test(id)) this.lookup(id);
  }

  private lookup(id: string) {
    const cached = this.aliases.get(id);
    if (cached) return cached;
    const request = this.getMember(id)
      .catch(() => undefined)
      .then((member) => {
        const aliases = [member?.profile?.api_app_id, member?.profile?.bot_id].filter(
          (value): value is string => typeof value === 'string' && !!value,
        );
        if (this.aliases.get(id) === request) {
          if (member) this.aliases.set(id, aliases);
          else this.aliases.delete(id);
        }
        return aliases;
      });
    this.aliases.set(id, request);
    return request;
  }

  matches(senders: string[]): boolean | Promise<boolean> {
    if (!this.ids.size) return false;
    if (senders.some((id) => this.ids.has(id))) return true;
    if (!senders.some((id) => /^[AB]/.test(id))) return false;

    // Custom-name bot messages may only carry the app or bot ID.
    const pending: Promise<Aliases>[] = [];
    const matches = (aliases: Aliases) => aliases.some((id) => senders.includes(id));
    for (const id of this.ids) {
      if (!MEMBER_ID.test(id)) continue;
      const aliases = this.lookup(id);
      if (Array.isArray(aliases)) {
        if (matches(aliases)) return true;
      } else pending.push(aliases);
    }
    return pending.length ? Promise.all(pending).then((results) => results.some(matches)) : false;
  }
}
