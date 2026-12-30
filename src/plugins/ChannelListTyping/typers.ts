export type TypingRecord = {
  channelId?: string | null;
  threadTs?: string | null;
  memberId?: string | null;
  memberIsSelf?: boolean | null;
};

type TypingState = Readonly<Record<string, TypingRecord>>;

export function createTypingSelector(includeThreads: boolean) {
  const cache = new WeakMap<TypingState, Map<string, string[]>>();
  return (typing: TypingState | undefined, channelId: string): readonly string[] | undefined => {
    if (!typing) return undefined;
    let byChannel = cache.get(typing);
    if (!byChannel) {
      byChannel = new Map();
      for (const { channelId: id, threadTs, memberId, memberIsSelf } of Object.values(typing)) {
        if (!id || !memberId || memberIsSelf || (!includeThreads && threadTs)) continue;
        const ids = byChannel.get(id);
        if (!ids) byChannel.set(id, [memberId]);
        else if (!ids.includes(memberId)) ids.push(memberId);
      }
      cache.set(typing, byChannel);
    }
    return byChannel.get(channelId);
  };
}

export type Row = { isMuted?: boolean; isSelected?: boolean; isTyping?: boolean };

/** Rows where Slack already animates typing itself (1:1 DMs) are left to Slack. */
export function showTypingIn(row: Row | null, includeCurrent: boolean, includeMuted: boolean): boolean {
  return !!row && !row.isTyping && (includeCurrent || !row.isSelected) && (includeMuted || !row.isMuted);
}

type Translate = (text: string, values?: Record<string, unknown>) => string;

/** Slack's own "A and B are typing" sentence, folding the rest into "N others" past `max` names. */
export function typingSentence(names: string[], typing: Translate, today: Translate, max = 4): string {
  if (names.length === 1) return strip(typing('<b>{name}</b> is typing', { name: names[0] }));
  const named = names.length > max ? names.slice(0, max - 1) : names.slice(0, -1);
  const rest = names.length - named.length;
  const last =
    rest === 1 && names.length <= max
      ? names.at(-1)
      : today('{count, plural, =1 {# other} other {# others}}', { count: rest });
  return strip(
    typing('<b>{name}</b> and <b>{other_name}</b> are typing', { name: named.join(', '), other_name: last }),
  );
}

const strip = (text: string) => text.replace(/<\/?b>/g, '');
