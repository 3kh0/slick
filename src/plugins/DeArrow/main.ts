import type { SlickMainPlugin } from '$slick';
import { parseBranding, VIDEO_ID, type Branding } from './branding.ts';
import { id } from './meta.ts';

export default {
  id,
  capabilities: ['net'],

  rpc: {
    async branding(ctx, args) {
      const [videoId] = args;
      if (typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) throw new Error('bad video id');

      const response = await ctx.net.fetch(`https://sponsor.ajay.app/api/branding?videoID=${videoId}`);
      if (response.status !== 404 && (response.status < 200 || response.status >= 300)) {
        throw new Error(`HTTP ${response.status}`);
      }
      let data: unknown = null;
      try {
        data = response.body ? JSON.parse(response.body) : null;
      } catch {
        if (response.status !== 404) throw new Error('invalid branding response');
      }
      const { title, thumbCandidates } = parseBranding(videoId, data);

      let thumbUrl: string | undefined;
      for (const candidate of thumbCandidates) {
        try {
          const thumb = await ctx.net.fetch(candidate, { method: 'HEAD' });
          if (thumb.status === 200) {
            thumbUrl = candidate;
            break;
          }
        } catch {}
      }
      const branding: Branding = {};
      if (title !== undefined) branding.title = title;
      if (thumbUrl !== undefined) branding.thumbUrl = thumbUrl;
      return branding.title !== undefined || branding.thumbUrl !== undefined ? branding : null;
    },
  },
} satisfies SlickMainPlugin;
