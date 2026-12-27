type Entry = { id?: string };

/** Adds plugin buttons to Slack's toolbar list after Reply in thread, or Add reaction on thread replies. */
export function withActions<A extends Entry>(actions: A[], added: A[]): A[] {
  const missing = added.filter(({ id }) => !actions.some((action) => action.id === id));
  if (!missing.length) return actions;
  const anchor = ['comment', 'add_reaction']
    .map((id) => actions.findIndex((action) => action.id === id))
    .find((index) => index >= 0);
  return actions.toSpliced(anchor === undefined ? actions.length : anchor + 1, 0, ...missing);
}

// Slack keys each toolbar button `<action id>_button`; quick reactions and the overflow menu aren't.
const isButton = (key: string, id: string) => key === `${id}_button` || key.endsWith(`$${id}_button`);

/** Puts plugin buttons among the rendered ones, following the order of the toolbar list. */
export function placeButtons<T>(children: T[], keyOf: (child: T) => string, order: string[], added: Map<string, T>) {
  const result = [...children];
  let after = -1;
  for (const id of order) {
    const found = result.findIndex((child) => isButton(keyOf(child), id));
    if (found >= 0) after = found;
    else if (added.has(id)) {
      const first = result.findIndex((child) => keyOf(child).endsWith('_button'));
      after = after >= 0 ? after + 1 : first >= 0 ? first : Math.max(0, result.length - 1);
      result.splice(after, 0, added.get(id)!);
    }
  }
  return result;
}
