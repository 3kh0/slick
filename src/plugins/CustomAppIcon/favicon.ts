type State = { connectivity?: { clientOnline?: boolean; serviceOnline?: boolean }; unreadCounts?: any };
type Highlights = (state: State) => number;
const isHighlights = (value: unknown): value is Highlights =>
  typeof value === 'function' && value.name === 'getTotalUnreadHighlights';

export function faviconState(getExport: (matcher: typeof isHighlights) => Highlights | undefined) {
  let highlights: Highlights | undefined;
  return (state: State): string => {
    highlights ??= getExport(isHighlights);
    const online = !state?.connectivity || (!!state.connectivity.clientOnline && !!state.connectivity.serviceOnline);
    const mentions = (highlights ? highlights(state) : state?.unreadCounts?.totalUnreadHighlights) > 0;
    const unreads = state?.unreadCounts?.totalUnreads > 0;
    return `${!online || (!mentions && !unreads)}:${mentions}`;
  };
}

export type FaviconStore = {
  getState(): State;
  subscribe(notify: () => void): () => void;
  subscribeImmediate?(notify: () => void): () => void;
};

export function faviconStore(store: FaviconStore, selector: (state: State) => string) {
  return {
    subscribe: (notify: () => void) => (store.subscribeImmediate ?? store.subscribe).call(store, notify),
    getSnapshot: () => selector(store.getState()),
  };
}
