import type { Reaction } from '../media/peer.ts';

export type Burst = Reaction & { id: number; userId: string; name: string; position: number };

export function reactionChips(items: Burst[], localUserId: string) {
  const groups = new Map<string, { reaction: Reaction; people: Map<string, string> }>();
  for (const { kind, value, userId, name } of items) {
    const group = groups.get(value) ?? { reaction: { kind, value }, people: new Map<string, string>() };
    group.people.set(userId, name);
    groups.set(value, group);
  }
  return [...groups.values()].map(({ reaction, people }) => {
    const names = [...people.values()];
    const first = names[0].split(' ')[0];
    return {
      reaction,
      label: names.length > 1 ? `${first} + ${names.length - 1} more` : first,
      names,
      mine: people.has(localUserId),
    };
  });
}
