import { SlickPlugin, type Delta } from '$slick';
import { copyAsMarkdown } from './copy.ts';
import { transformOps } from './markdown.ts';
import * as meta from './meta.ts';

const LIVE = ['bold', 'italic', 'strike', 'code', 'links', 'copy'] as const;
type DeltaConstructor = new (ops?: unknown[]) => Delta;

export default class NotShitMarkdown extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['onMessageSendDelta'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = LIVE;

  start() {
    // On window so it runs after Slack's own copy handler has filled the clipboard.
    window.addEventListener(
      'copy',
      (event) => {
        if (this.config.copy) copyAsMarkdown(event.clipboardData);
      },
      { signal: this.api.signal },
    );
    this.api.onMessageSendDelta((delta) => {
      // The inline parser mangles a plain-text ``` fence into inline code, so
      // leave such messages alone (Slack's own code blocks are line formats,
      // which transformOps skips). Join first: Quill splits ops at
      // formatting boundaries and a fence can straddle two.
      const text = delta.ops.map((op) => ('insert' in op && typeof op.insert === 'string' ? op.insert : '')).join('');
      if (text.includes('```')) return delta;
      const ops = transformOps(delta.ops, this.config);
      if (ops === delta.ops) return delta;
      // The send hook is synchronous, so async blocks.makeDelta is out; reuse
      // the incoming Delta's constructor, which is the one Slack expects.
      const DeltaClass = delta.constructor as DeltaConstructor;
      return new DeltaClass(ops);
    });
  }
}
