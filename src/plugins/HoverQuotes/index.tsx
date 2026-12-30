import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

type PreviewProps = { withQuotes?: boolean };

export default class HoverQuotes extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = [] as const;

  start() {
    const InHoverCard = React.createContext(false);
    this.api.patchComponent('MessageHoverCard', (Original) => (props) => (
      <InHoverCard.Provider value>
        <Original {...props} />
      </InHoverCard.Provider>
    ));
    // Slack's card leaves withQuotes off, which flattens quote blocks into plain text.
    this.api.patchComponent<PreviewProps>('SimpleMessagePreview', (Original) => (props) => {
      const inHoverCard = React.useContext(InHoverCard);
      return <Original {...props} withQuotes={inHoverCard || props.withQuotes} />;
    });
  }
}
