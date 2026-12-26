// Web half: the extension background or Violentmonkey reads the page with the
// browser's slack.com cookies (the extension needs its optional *.slack.com access).

import type { SlickBrowserPlugin } from '../../extension/mainHost.ts';
import { loadAppPage } from './data.ts';
import { UNAVAILABLE, marketplaceUrl } from './main.ts';
import { id } from './meta.ts';

const plugin: SlickBrowserPlugin = {
  id,
  capabilities: ['net'],

  rpc: {
    async marketplace(ctx, [appId, teamId]) {
      return loadAppPage(String(appId), marketplaceUrl(appId, teamId), async (url) => {
        const response = await ctx.net.fetch(url, {
          credentials: 'include',
          signal: AbortSignal.timeout(15_000),
        });
        if (response.status < 200 || response.status >= 300) throw new Error(UNAVAILABLE);
        return response.body;
      });
    },
  },
};

export default plugin;
