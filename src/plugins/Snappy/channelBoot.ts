import { preloadAfterChunk } from '../../app/slack/webpack.ts';

function channelChunks(source: string): string[] {
  const start = source.indexOf('function preloadClientAfterReskin(');
  if (start < 0) return [];
  const end = source.indexOf('}catch', start);
  if (end < 0 || end - start > 32000) return [];
  const body = source.slice(start, end);
  for (const group of body.matchAll(/Promise\.all\(\[([^[\]]+)\]\)/g)) {
    const names = new Set<string>();
    for (const match of group[1].matchAll(/\.e\(["']([\w-]+)["']\)/g)) names.add(match[1]);
    if (names.has('client-channel-view') && names.has('client-boot-shared') && names.size <= 150) return [...names];
  }
  return [];
}

export function preloadChannel() {
  const client = /^\/client\/([ET][A-Z0-9]+)(?:\/[CDG][A-Z0-9]+)?\/?$/;
  const workspace = client.exec(location.pathname)?.[1];
  if (!workspace) return;
  const active = () => client.exec(location.pathname)?.[1] === workspace;
  preloadAfterChunk('slack-kit-gantry-v2-styles', () =>
    active() ? ['client-boot-shared', 'client-boot-vendors', 'client-boot-render'] : [],
  );
  preloadAfterChunk('client-boot-render', (factories) => {
    if (!active()) return [];
    for (const factory of factories) {
      const chunks = channelChunks(Function.prototype.toString.call(factory));
      if (chunks.length) return chunks;
    }
    return [];
  });
}
