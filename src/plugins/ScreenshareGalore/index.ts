import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

export default class ScreenshareGalore extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['huddles'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private release: (() => void) | undefined;

  start() {
    this.release = this.api.huddles.liftScreenshareLimit();
  }

  stop() {
    this.release?.();
    this.release = undefined;
  }
}
