import { SlickPlugin, type SlackMember } from '$slick';
import { cleanZalgo } from './clean.ts';
import * as meta from './meta.ts';

export default class AntiZalgo extends SlickPlugin {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly requiredAPIs = ['redux'] as const;

  start() {
    this.api.redux.patchSlice<SlackMember>('members', (_id, member) => cleanZalgo(member));
    // Name pronunciation is fetched outside the members slice.
    this.api.patchComponent<{ headerData?: unknown }>('PronounsAndNamePronunciation', (Original) => (props) => (
      <Original {...props} headerData={cleanZalgo(props.headerData)} />
    ));
    this.api.setStyle(`
      .p-rich_text_block, .p-section_block__text {
        overflow: clip;
        overflow-clip-margin: 4px;
      }
    `);
  }
}
