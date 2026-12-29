import { SlickPlugin } from '$slick';
import { customSoundUrl } from './sounds.ts';
import * as meta from './meta.ts';

export default class CustomSounds extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['notifications'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['soundPath'];

  private storedUrl: string | null = null;
  private generation = 0;

  private get soundPath(): string {
    return String(this.config.soundPath ?? '').trim();
  }

  start() {
    this.api.notifications.sound(() => this.soundUrl() ?? undefined);
    void this.load();
  }

  onSettingsChange() {
    void this.load();
  }

  private async load() {
    if (this.api.loader === 'electron') return;
    const generation = ++this.generation;
    const url = this.soundPath ? await this.api.storedFileUrl('soundPath') : null;
    if (generation !== this.generation || this.api.signal.aborted) {
      if (url) URL.revokeObjectURL(url);
      return;
    }
    if (this.storedUrl) URL.revokeObjectURL(this.storedUrl);
    this.storedUrl = url;
  }

  private soundUrl(): string | null {
    const path = this.soundPath;
    if (!path) return null;
    return this.api.loader === 'electron' ? customSoundUrl(path) : this.storedUrl;
  }

  stop() {
    if (this.storedUrl) URL.revokeObjectURL(this.storedUrl);
    this.storedUrl = null;
  }
}
