// Mask, substitute or remove configured words by transforming `state.messages`
// on read, so React never sees the original (no flash of the uncensored word).
//
// `messages` is nested two levels (`messages[channelId][ts]`): the patchSlice
// callback gets a channel bucket, not a message.
//
// Matching is the Advanced Profanity Filter extension's own engine
// (Word/Wordlist/Filter, GPL-3.0), ported from
// https://github.com/FrostCo/AdvancedProfanityFilter.

import { SlickPlugin, type ComponentType, type SlackMessage } from '$slick';
import { buildFilter, resolveStyle, type ApfSettings } from './apf.ts';
import Filter from './filter.ts';
import { filterMessage } from './message.ts';
import * as meta from './meta.ts';

type SearchProps = {
  result?: { messages?: SlackMessage[] };
};

const LIVE = [
  'filterProfanity',
  'terms',
  'style',
  'replacement',
  'keepFirstLetter',
  'keepLastLetter',
  'censorFixedLength',
  'preserveCase',
  'substitutionMark',
  'allowlist',
  'wordMatchMethod',
  'wordRepeat',
  'wordSeparators',
] as const;

export default class Censorship extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['notifications', 'react', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = LIVE;

  private filter: Filter | undefined;
  private removePatch: (() => void) | null = null;

  private syncPatch(refreshExisting = false) {
    const want = Object.keys(this.filter?.wordlists[0]?.list ?? {}).length > 0;
    if (want !== !!this.removePatch) {
      if (want) {
        this.removePatch = this.api.redux.patchSlice<object>('messages', (_channelId, bucket) => {
          if (!bucket || typeof bucket !== 'object') return bucket;
          return this.api.redux.mapEntries<SlackMessage>(bucket, (_ts, message) => this.apply(message));
        });
      } else {
        const remove = this.removePatch;
        this.removePatch = null;
        remove?.();
      }
      return;
    }
    // mapEntries memos on the patch version; without a refresh it keeps
    // serving results masked with the old terms.
    if (refreshExisting && want) this.api.redux.refresh();
  }

  start() {
    this.compile();
    this.syncPatch();
    this.patchMessageRows();
    this.patchSearch();
    this.patchActivityFeed();
    this.api.notifications.transform(({ name, message }) =>
      name === 'showNotification' ? this.apply(message) : undefined,
    );
    const wordlist = Object.keys(this.filter?.wordlists[0]?.list ?? {});
    this.log(
      wordlist.length
        ? `filtering with ${wordlist.length} words (${resolveStyle(this.config.style)})`
        : 'no terms configured',
    );
  }

  onSettingsChange() {
    this.compile();
    this.syncPatch(true);
  }

  private compile() {
    this.filter = buildFilter(this.config as unknown as ApfSettings);
    for (const skipped of this.filter.wordlists[0]?.skipped ?? []) {
      this.log(`skipped '${skipped.word}':`, skipped.reason);
    }
  }

  private apply(message?: SlackMessage): SlackMessage | undefined {
    return this.filter ? filterMessage(message, this.filter) : message;
  }

  /** These rows receive copied message props, so the store patch alone can't
   *  update an already mounted conversation. */
  private patchMessageRows() {
    for (const name of ['MessageWrapper', 'ThreadRootGeneric']) {
      this.api.patchComponent<{ msg?: SlackMessage }>(name, (Original) => (props) => {
        const React = this.api.react;
        const version = this.api.redux.usePatchVersion();
        const msg = React.useMemo(() => this.apply(props.msg), [props.msg, version]);
        return React.createElement(Original, { ...props, msg });
      });
    }
  }

  /** `ActivityItem` gets its own message payload, not one from the store. */
  private patchActivityFeed() {
    this.api.patchComponent<{ msg?: SlackMessage }>('ActivityItem', (Original) => (props) => {
      const React = this.api.react;
      const version = this.api.redux.usePatchVersion();
      const msg = React.useMemo(() => this.apply(props.msg), [props.msg, version]);
      return React.createElement(Original, { ...props, msg });
    });
  }

  // Search keeps its own copies that never pass through `messages`.
  private patchSearch() {
    this.api.patchComponent<SearchProps>(
      'MessageListItem',
      (Original) => (props) => this.renderSearch(Original, props),
    );
  }

  private renderSearch(Original: ComponentType<SearchProps>, props: SearchProps) {
    const React = this.api.react;
    const version = this.api.redux.usePatchVersion();
    const result = React.useMemo(() => {
      const found = props.result?.messages;
      if (!found?.length) return props.result;
      const next = found.map((msg) => this.apply(msg) ?? msg);
      return next.some((msg, i) => msg !== found[i]) ? { ...props.result, messages: next } : props.result;
    }, [props.result, version]);
    return React.createElement(Original, { ...props, result });
  }
}
