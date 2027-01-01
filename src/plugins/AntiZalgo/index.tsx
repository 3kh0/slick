import { SlickPlugin, type SlackBot, type SlackMember } from '$slick';
import { cleanZalgo } from './clean.ts';
import * as meta from './meta.ts';

type SenderProps = { name?: string; overrideNameText?: string };
type LocationProps = { city?: unknown; state?: unknown; country?: unknown };

export default class AntiZalgo extends SlickPlugin {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly requiredAPIs = ['members', 'redux'] as const;

  start() {
    // The profile editor saves what it reads from the store, so leave your own member alone.
    this.api.redux.patchSlice<SlackMember>('members', (id, member) =>
      id === this.api.members.getCurrentMemberId() ? member : cleanZalgo(member),
    );
    this.api.redux.patchSlice<SlackBot>('bots', (_id, bot) => cleanZalgo(bot));
    this.api.patchComponent<SenderProps>('BaseMessageSender', (Original) => (props) => (
      <Original {...props} name={cleanZalgo(props.name)} overrideNameText={cleanZalgo(props.overrideNameText)} />
    ));
    // Name pronunciation and location are fetched outside the members slice.
    this.api.patchComponent<{ headerData?: unknown }>('PronounsAndNamePronunciation', (Original) => (props) => (
      <Original {...props} headerData={cleanZalgo(props.headerData)} />
    ));
    this.api.patchComponent<LocationProps>('PrimaryLocation', (Original) => (props) => (
      <Original
        {...props}
        city={cleanZalgo(props.city)}
        state={cleanZalgo(props.state)}
        country={cleanZalgo(props.country)}
      />
    ));
    this.api.setStyle(`
      .p-rich_text_block, .p-section_block__text, .p-section_block__fields, .p-context_block_element,
      .p-header_block__text, .c-message_kit__gutter__right:has(> .c-message_kit__text),
      .c-message_attachment__pretext, .c-message_attachment__row, .c-message_attachment__field,
      .c-search_message__body, [data-singer-person-profile] p {
        overflow: clip;
        overflow-clip-margin: 4px;
      }
      .c-message_attachment__pretext {
        display: block;
      }
    `);
  }
}
