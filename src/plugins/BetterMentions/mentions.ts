import type { Block, SlackMember, SlackMessage, SlickAPI } from '$slick';

export type Person = {
  id: string;
  name: string;
  until?: number;
  reply?: string;
};

export type Notice = {
  channel: string;
  ts: string;
  thread?: string;
  missing: Person[];
  away: Person[];
  native?: Prompt;
  added?: number;
  notified?: boolean;
  busy?: boolean;
};

export type Prompt = {
  channel: string;
  ts: string;
  thread?: string;
  kind: 'missing' | 'away';
  callback?: string;
  attachmentId?: string;
  invite?: boolean;
  notify?: string;
  users: string[];
};

export function mentions(blocks: unknown) {
  const users = new Set<string>();
  const groups = new Set<string>();
  function visit(elements: unknown) {
    if (!Array.isArray(elements)) return;
    for (const e of elements) {
      if (e?.type === 'user' && typeof e.user_id === 'string') users.add(e.user_id);
      if (e?.type === 'usergroup' && typeof e.usergroup_id === 'string') groups.add(e.usergroup_id);
      if (['rich_text', 'rich_text_section', 'rich_text_list'].includes(e?.type)) visit(e.elements);
    }
  }
  visit(blocks);
  return { users, groups };
}

export function promptFor(msg: SlackMessage): Prompt | undefined {
  const { channel, ts, thread_ts: thread } = msg;
  if (!channel || !ts || !msg.is_ephemeral) return;
  if (msg.subtype === 'ooo_auto_reply') {
    return { channel, ts, thread, kind: 'away', users: msg.user && msg.user !== 'USLACKBOT' ? [msg.user] : [] };
  }
  if (msg.user !== 'USLACKBOT') return;
  const attachment = msg.attachments?.find(
    (a) =>
      typeof a.callback_id === 'string' && /^(consistentephemeralmentions|ephusergroupmentions)/.test(a.callback_id),
  );
  const users = [...mentions(msg.blocks).users];
  if (!attachment && (msg.attachments?.length || !users.length)) return;
  const actions = Array.isArray(attachment?.actions) ? attachment.actions : [];
  return {
    channel,
    ts,
    thread,
    kind: 'missing',
    users,
    callback: attachment?.callback_id as string | undefined,
    attachmentId: attachment?.id as string | undefined,
    invite: actions.some((a) => a.name === 'invite'),
    notify: actions.find((a) => a.name === 'notify')?.id,
  };
}

export function matches(notice: Notice, prompt: Prompt) {
  if (prompt.channel !== notice.channel || prompt.thread !== notice.thread) return false;
  const people = notice[prompt.kind];
  if (!people.length) return false;
  const delta = Number(prompt.ts) - Number(notice.ts);
  if (!(delta > 0 && delta < 10)) return false;
  // Slackbot embeds the send timestamp without the decimal in group callbacks.
  const parent = prompt.callback?.split('_').find((part) => /^\d{16}$/.test(part));
  if (parent) return parent === notice.ts.replace('.', '');
  if (prompt.kind === 'missing' && delta > 0.00001) return false;
  return (
    (prompt.kind === 'away' || prompt.users.length > 0) && prompt.users.every((id) => people.some((p) => p.id === id))
  );
}

async function membersOf(api: SlickAPI, groupId: string): Promise<string[]> {
  const group = api.redux.getRawState()?.userGroups?.[groupId];
  if (Array.isArray(group?.users) && group.users.length === group.user_count) return group.users;
  const users: string[] = [];
  let cursor: string | undefined;
  do {
    api.signal.throwIfAborted();
    const page = await api.redux.dispatchThunk<{ users: string[]; nextCursor?: string }>(
      'fetchAndUpsertUserGroupMembers',
      { groupId, cursor },
    );
    if (!page?.users || (cursor && cursor === page.nextCursor)) throw new Error('Incomplete group membership');
    users.push(...page.users);
    cursor = page.nextCursor;
  } while (cursor);
  return users;
}

async function replyText(api: SlickAPI, value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return '';
  let blocks: Block[];
  try {
    blocks = JSON.parse(value);
  } catch {
    return value;
  }
  if (!Array.isArray(blocks) || !blocks.every((block) => block?.type === 'rich_text')) return value;
  return api.blocks.toPlainText(blocks);
}

export function outOfOffice(profile: SlackMember['profile'], now: number) {
  return (
    profile?.status_text_canonical === 'Out of office' &&
    (!profile.status_expiration || Number(profile.status_expiration) > now)
  );
}

export async function resolveNotice(api: SlickAPI, msg: SlackMessage): Promise<Notice | undefined> {
  const { channel, ts, thread_ts } = msg;
  const self = api.members.getCurrentMemberId();
  if (!channel || !ts || !self || msg.user !== self || msg.is_ephemeral || msg.is_pending) return;
  const { users, groups } = mentions(msg.blocks);
  for (const group of groups) for (const id of await membersOf(api, group)) users.add(id);
  users.delete(self);
  if (!users.size) return;
  const conversation = api.channels.getCachedChannel(channel);
  const checkChannel = conversation && !conversation.is_im && !conversation.is_mpim;
  const missing: Person[] = [];
  const away: Person[] = [];
  const ids = [...users];
  const now = Date.now() / 1000;
  for (let i = 0; i < ids.length; i += 100) {
    api.signal.throwIfAborted();
    const userIds = ids.slice(i, i + 100);
    const [members] = await Promise.all([
      Promise.all(userIds.map((id) => api.members.getMember(id))),
      checkChannel && api.redux.dispatchThunk('getChannelMembershipInfoForUsers', { channelId: channel, userIds }),
    ]);
    const membership = api.redux.getRawState()?.membership?.[channel];
    for (const [index, member] of members.entries()) {
      if (!member || member.deleted) continue;
      const id = userIds[index];
      const profile = member.profile;
      const person = { id, name: profile?.display_name || profile?.real_name || member.real_name || member.name || id };
      if (checkChannel && membership?.[id]?.isKnown && membership[id].isMember === false) missing.push(person);
      if (outOfOffice(profile, now))
        away.push({
          ...person,
          until: Number(profile?.status_expiration) || undefined,
          reply: await replyText(api, profile?.ooo_message),
        });
    }
  }
  if (!missing.length && !away.length) return;
  return { channel, ts, thread: thread_ts === ts ? undefined : thread_ts, missing, away };
}
