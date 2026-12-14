import type { NotificationContext, SlackChannel, SlackMember, SlackMessage } from '$slick';
import { readLocalConfig } from '../../app/slack/localConfig.ts';
import { currentWorkspaceId } from '../../app/workspaces.ts';
import type { Sample } from './rules.ts';

export type State = {
  bootData?: { user_id?: string; team_id?: string; enterprise_id?: string };
  members?: Record<string, SlackMember>;
  channels?: Record<string, SlackChannel>;
};

export function memberName(member?: SlackMember) {
  return member?.profile?.display_name || member?.profile?.real_name || member?.real_name || member?.name;
}

export function conversation(id: string, channel?: SlackChannel) {
  if (channel?.is_mpim) return 'group';
  if (channel?.is_im || id.startsWith('D')) return 'dm';
  if (channel?.is_private || channel?.is_group) return 'private';
  return channel?.is_channel || channel?.is_private === false ? 'public' : '';
}

/** Every id the alert's workspace goes by, so an Enterprise Grid org matches by its org or its team id. */
export function workspaceIds(state: State, teamId?: string) {
  const teams = readLocalConfig().teams ?? {};
  const ids = new Set<string>();
  for (const id of [teamId, state.bootData?.team_id, state.bootData?.enterprise_id, currentWorkspaceId()]) {
    if (!id) continue;
    ids.add(id);
    const parent = teams[id]?.enterprise_id;
    if (typeof parent === 'string' && parent) ids.add(parent);
  }
  return [...ids];
}

export function mentions(text: string, me?: string) {
  const found = [];
  if (me && (text.includes('<@' + me + '>') || text.includes('<@' + me + '|'))) found.push('me');
  for (const match of text.matchAll(/<!(here|channel|everyone|subteam)(?=[>|^])/g)) {
    found.push(match[1] === 'subteam' ? 'group' : match[1]);
  }
  return found;
}

function blockText(node: any, depth = 0): string {
  if (!node || depth > 10) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map((child) => blockText(child, depth + 1)).join(depth === 0 ? '\n' : '');
  if (node.type === 'user') return '<@' + node.user_id + '>';
  if (node.type === 'usergroup') return '<!subteam^' + node.usergroup_id + '>';
  if (node.type === 'broadcast') return '<!' + node.range + '>';
  return blockText(node.text ?? node.elements ?? node.fields, depth + 1);
}

export function messageText(message: SlackMessage) {
  return (
    (typeof message.text === 'string' && message.text) ||
    blockText(message.blocks) ||
    message.attachments
      ?.map((item) => item.text || item.fallback || item.title)
      .filter(Boolean)
      .join('\n') ||
    ''
  );
}

export function sampleFor(ctx: NotificationContext, state: State): Sample {
  const message = ctx.originalMessage!;
  const channel = ctx.channelId ?? '';
  const info = state.channels?.[channel];
  const text = messageText(message);
  const kind = [];
  if (message.thread_ts && message.ts !== message.thread_ts) kind.push('reply');
  if (Array.isArray(message.files) && message.files.length) kind.push('file');
  if (message.attachments?.length) kind.push('attachment');
  if (text) kind.push('text');
  const author = [];
  if (message.bot_id || message.bot_profile || message.subtype === 'bot_message') author.push('bot');
  if (message.app_id || message.bot_profile?.app_id) author.push('app');
  if (!author.length && message.user) author.push('person');
  const me = state.bootData?.user_id;
  const mention = mentions(text, me);
  if (message.blocks && message.text) mention.push(...mentions(blockText(message.blocks), me));
  return {
    text,
    sender: ctx.senderId ?? '',
    channel,
    channelName: info?.name ?? '',
    workspace: workspaceIds(state, ctx.teamId),
    conversation: conversation(channel, info),
    author,
    mention,
    kind,
  };
}

const KEPT = ['type', 'ts', 'thread_ts', 'channel', 'team', 'user_team', 'source_team', 'client_msg_id', '_ignore_dnd'];
const SENDER = ['user', 'bot_id', 'bot_profile', 'username', 'icons', 'app_id'];

/** A copy Slack can build a banner from without the text, files, blocks or attachments. */
export function redactMessage(message: SlackMessage, anonymous: boolean): SlackMessage {
  const copy: SlackMessage = { text: 'New message' };
  for (const key of anonymous ? KEPT : [...KEPT, ...SENDER]) if (key in message) copy[key] = message[key];
  return copy;
}
