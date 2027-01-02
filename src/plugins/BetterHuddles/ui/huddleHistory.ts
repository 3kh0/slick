interface SlackEntry {
  id: string;
  isIA4: true;
  teamId: string;
  activeTab: string;
  state: Record<string, unknown>;
}

interface MainHistory {
  stack: { id: string; teamId: string }[];
  index: number;
}

function slackEntry(value: unknown): SlackEntry | null {
  const h = value as Partial<SlackEntry> | null;
  if (
    h?.isIA4 !== true ||
    typeof h.id !== 'string' ||
    !h.id ||
    typeof h.teamId !== 'string' ||
    !h.teamId ||
    typeof h.activeTab !== 'string' ||
    !h.activeTab ||
    !h.state ||
    typeof h.state !== 'object'
  )
    return null;
  return h as SlackEntry;
}

export function createHuddleHistory(read: () => unknown, push: (entry: SlackEntry) => void) {
  // Slack owns both stacks. Only the IDs distinguishing this call from its underlying views live here.
  const pages = new Set<string>();
  let team: string | undefined;
  let pushing = false;
  const current = () => {
    if (!pages.size) return null;
    const entry = slackEntry(read());
    return entry?.teamId === team ? entry : null;
  };
  const isPage = () => pages.has(current()?.id ?? '');
  return {
    open(teamId: string) {
      const before = slackEntry(read());
      if (!before || before.teamId !== teamId || pages.has(before.id)) return;
      pushing = true;
      try {
        push(before);
      } finally {
        pushing = false;
      }
      const after = slackEntry(read());
      if (after && after.id !== before.id && after.teamId === before.teamId) {
        team = teamId;
        pages.add(after.id);
      }
    },
    isPage,
    canStep(history: MainHistory | undefined, delta: 1 | -1) {
      if ((!pages.size && !pushing) || !history?.stack) return false;
      const from = history.stack[history.index];
      const to = history.stack[history.index + delta];
      if (!from || !to || from.teamId !== to.teamId) return false;
      return (pushing && delta === 1) || pages.has(from.id) || pages.has(to.id);
    },
    // Slack otherwise skips identical channel views when traversing the pair.
    keepStep(showing: boolean) {
      const target = current();
      if (!target) return false;
      return showing || pages.has(target.id);
    },
    reset: () => {
      pages.clear();
      team = undefined;
    },
  };
}
