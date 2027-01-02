import { SlickPlugin } from '$slick';
import type { ActionEntry } from './actions.ts';
import { EDITOR_CSS, type EditorHost, HeaderEditor } from './editor.tsx';
import { HEADER_CSS, setupHeader, type Store } from './header.tsx';
import { type Layout, parseLayout, serializeLayout } from './layout.ts';
import * as meta from './meta.ts';

const SAVE_DELAY = 300;

export default class MessageHeaders extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements', 'members', 'menu', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['layout'];

  private layout!: Store<Layout>;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  start(): void {
    this.layout = new this.api.Store<Layout>(parseLayout(this.config.layout));
    const plugins = new this.api.Store<ActionEntry[]>([]);
    this.api.setStyle(HEADER_CSS + EDITOR_CSS);

    const { Slack, discoverActions } = setupHeader(this.api, this.layout, plugins, this.log);
    const host: EditorHost = {
      api: this.api,
      layout: this.layout,
      plugins,
      Slack,
      change: (layout) => this.change(layout),
      discover: () => {
        discoverActions().catch((error) => this.log(`could not read menu actions: ${String(error)}`));
      },
    };
    this.api.settings.panel(() => <HeaderEditor host={host} />);
  }

  stop(): void {
    if (this.saveTimer) this.save();
  }

  onSettingsChange(): void {
    // Our own save coming back must not undo a change made since.
    if (this.saveTimer) return;
    const layout = parseLayout(this.config.layout);
    if (serializeLayout(layout) !== serializeLayout(this.layout.get())) this.layout.set(layout);
  }

  private change(layout: Layout): void {
    this.layout.set(layout);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY);
  }

  private save(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.api.settings.set('layout', serializeLayout(this.layout.get())).then(
      (saved) => saved || this.log('could not save the layout'),
      (error) => this.log(`could not save the layout: ${String(error)}`),
    );
  }
}
