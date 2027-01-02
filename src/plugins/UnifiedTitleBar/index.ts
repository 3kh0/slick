import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

// The window frame is fixed at creation, so desktop/unifiedTitleBar.ts does the work.
export default class UnifiedTitleBar extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  start() {}
}
