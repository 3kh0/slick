// Files channels mentioned by a bot's DMs into a sidebar section and collects their links.

import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

type Found = {
  channelId: string;
  name: string;
  /** where the first link came from */
  source?: string;
  links: string[];
  moved: boolean;
};
type Section = { id: string; name: string; emoji: string };

const CHANNEL_MENTION = /<#([CG][A-Z0-9]+)(?:\|[^>]*)?>/g;
const SLACK_LINK = /<(https?:\/\/[^|>\s]+)(?:\|[^>]*)?>/g;
const BARE_LINK = /https?:\/\/[^\s<>|)]+/g;
/** the keys that hold a full URL in a message's blocks and attachments */
const URL_KEYS = new Set(['url', 'original_url', 'from_url', 'title_link']);

/**
 * Every link in a topic/description string or a whole message, figma ones first.
 * Slack shortens a link's `text`, so the real URL is only in the blocks and attachments.
 */
function linksIn(source: unknown): string[] {
  const out = new Set<string>();
  const walk = (value: unknown, key?: string) => {
    if (typeof value === 'string') {
      if (key && URL_KEYS.has(key)) {
        if (/^https?:\/\//i.test(value)) out.add(value);
      } else if (!key || key === 'text') {
        for (const m of value.matchAll(SLACK_LINK)) out.add(m[1]);
        for (const m of value.matchAll(BARE_LINK)) out.add(m[0]);
      }
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, key);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  };
  walk(source);
  return [...out];
}
const isFigma = (url: string) => /(^|\.)figma\.com\//i.test(url);

/** `books` -> `:books:`, a real emoji character stays as it is */
const emojiMrkdwn = (emoji: string) => (/^[\w+-]+$/.test(emoji) ? `:${emoji}:` : emoji);

export default class OrganizedBirthday extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['section', 'botUserId', 'channelMessages'];

  private readonly results = new this.api.Store<Found[]>([]);

  async start() {
    const saved = await this.api.storage.get<Found[]>('results', []);
    if (this.api.signal.aborted) return;
    this.results.set(saved);
    this.api.settings.panel(() => <this.Panel />);
  }

  private call<T>(method: string, params: Record<string, string> = {}) {
    return this.api.userAPI<T>(method, params, {
      rateLimitRetries: 3,
      signal: this.api.signal,
    });
  }

  private async listSections(): Promise<Section[]> {
    const res = await this.call<{
      channel_sections?: { channel_section_id: string; name?: string; type?: string; emoji?: string }[];
    }>('users.channelSections.list');
    return (res.channel_sections ?? []).map((s) => ({
      id: s.channel_section_id,
      name: s.name || s.type || s.channel_section_id,
      emoji: s.emoji ?? '',
    }));
  }

  /** channel IDs mentioned anywhere in the DM, text and blocks both */
  private async mentionedChannels(): Promise<string[]> {
    const { channel } = await this.call<{ channel: { id: string } }>('conversations.open', {
      users: this.config.botUserId,
      return_im: 'false',
    });
    const ids = new Set<string>();
    const scan = (msg: unknown) => {
      // blocks carry the same mentions as text, so the JSON covers both
      const raw = JSON.stringify(msg);
      for (const m of raw.matchAll(CHANNEL_MENTION)) ids.add(m[1]);
      for (const m of raw.matchAll(/"channel_id":"([CG][A-Z0-9]+)"/g)) ids.add(m[1]);
    };
    let cursor = '';
    do {
      const page = await this.call<{
        messages: unknown[];
        response_metadata?: { next_cursor?: string };
      }>('conversations.history', {
        channel: channel.id,
        limit: '200',
        ...(cursor && { cursor }),
      });
      for (const msg of page.messages) scan(msg);
      cursor = page.response_metadata?.next_cursor ?? '';
    } while (cursor);
    const pins = await this.call<{ items?: { message?: unknown }[] }>('pins.list', { channel: channel.id }).catch(
      () => null,
    );
    for (const item of pins?.items ?? []) scan(item.message);
    return [...ids];
  }

  /** topic, description, latest messages and pins, in that order */
  private async linksFor(channelId: string): Promise<Pick<Found, 'name' | 'links' | 'source'>> {
    const info = await this.call<{
      channel: { name?: string; topic?: { value: string }; purpose?: { value: string } };
    }>('conversations.info', { channel: channelId });
    const sources: [string, unknown][] = [
      ['topic', info.channel.topic?.value],
      ['description', info.channel.purpose?.value],
    ];
    const recent = await this.call<{ messages: unknown[] }>('conversations.history', {
      channel: channelId,
      limit: String(this.config.channelMessages),
    }).catch(() => null);
    for (const msg of recent?.messages ?? []) sources.push(['recent message', msg]);
    const pins = await this.call<{ items?: { message?: unknown }[] }>('pins.list', { channel: channelId }).catch(
      () => null,
    );
    for (const item of pins?.items ?? []) sources.push(['pinned message', item.message]);

    const links: string[] = [];
    let source: string | undefined;
    for (const [from, content] of sources)
      for (const url of linksIn(content)) {
        if (links.includes(url)) continue;
        links.push(url);
        source ??= from;
      }
    links.sort((a, b) => Number(isFigma(b)) - Number(isFigma(a)));
    return { name: info.channel.name ?? channelId, links, source };
  }

  /** Moves the channels and collects links. Progress goes through `report`. */
  private async run(report: (text: string) => void): Promise<void> {
    if (!this.config.section) throw new Error('Pick a channel section below first');
    report('Reading DMs…');
    const ids = await this.mentionedChannels();
    report(`Found ${ids.length} channels, moving…`);
    if (ids.length) {
      await this.call('users.channelSections.channels.bulkUpdate', {
        insert: JSON.stringify([{ channel_section_id: this.config.section, channel_ids: ids }]),
      });
    }
    const found: Found[] = [];
    for (const [i, channelId] of ids.entries()) {
      if (this.api.signal.aborted) return;
      report(`Checking links ${i + 1}/${ids.length}…`);
      try {
        found.push({ channelId, moved: true, ...(await this.linksFor(channelId)) });
      } catch (e) {
        this.log('failed for', channelId, e);
        found.push({ channelId, name: channelId, links: [], moved: true });
      }
    }
    // figma-bearing channels first
    found.sort((a, b) => Number(b.links.some(isFigma)) - Number(a.links.some(isFigma)) || a.name.localeCompare(b.name));
    this.results.set(found);
    await this.api.storage.set('results', found);
    report(`Done: ${ids.length} channels moved.`);
  }

  private readonly Panel = () => {
    const { Button, MrkdwnElement } = this.api.elements;
    const results = this.results.use();
    const [status, setStatus] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [sections, setSections] = React.useState<Section[] | null>(null);
    const [sectionError, setSectionError] = React.useState('');
    const [sectionsOpen, setSectionsOpen] = React.useState(false);
    const section = this.config.section;

    React.useEffect(() => {
      this.listSections().then(setSections, (e) => setSectionError(String(e?.message ?? e)));
      // only on mount; the list is fetched again when the panel is reopened
    }, []);

    const go = async () => {
      setBusy(true);
      try {
        await this.run(setStatus);
      } catch (e) {
        setStatus(`Failed: ${(e as Error)?.message ?? e}`);
      } finally {
        setBusy(false);
      }
    };

    const chosen = sections?.find((s) => s.id === section);
    const row = (s: Section) => (
      <>
        {s.emoji && <MrkdwnElement text={emojiMrkdwn(s.emoji)} />} {s.name}
      </>
    );

    return (
      <div>
        <p>Channel section: </p>
        {sectionError && <p>Couldn't load sections: {sectionError}</p>}
        {!sections && !sectionError && <p>Loading sections…</p>}
        {sections && (
          <div>
            <button
              type="button"
              className="c-button c-button--outline c-button--medium"
              aria-haspopup="true"
              aria-expanded={sectionsOpen}
              onClick={() => setSectionsOpen(!sectionsOpen)}
            >
              {chosen ? row(chosen) : 'Choose a section'}
            </button>
            {sectionsOpen && (
              <ul aria-label="Channel section">
                {sections.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="c-button-unstyled"
                      aria-current={s.id === section}
                      onClick={() => {
                        void this.api.settings.set('section', s.id);
                        setSectionsOpen(false);
                      }}
                    >
                      {row(s)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <Button type="primary" size="medium" onClick={go} disabled={busy}>
          Run now
        </Button>
        {status && <p>{status}</p>}
        <ul>
          {results.map((r) => (
            <li key={r.channelId}>
              <strong>#{r.name}</strong>
              {r.links.length ? (
                <ul>
                  {r.links.map((url) => (
                    <li key={url}>
                      <a href={url} target="_blank" rel="noreferrer">
                        {url}
                      </a>
                      {isFigma(url) ? ' (Figma)' : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                ' — no links found'
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };
}
