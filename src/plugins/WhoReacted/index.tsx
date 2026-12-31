// Show who reacted, inside each reaction pill. The ids arrive as
// Reaction's props.users, but the pill is its UnstyledButton, so a context
// carries them across.

import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

type ReactionProps = { users?: string[] };
type ButtonProps = { 'data-qa'?: string; children?: React.ReactNode };

/** Stable identity, so context consumers do not re-render for an empty list. */
const NO_REACTORS: string[] = [];

export default class WhoReacted extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private readonly ReactorsContext = React.createContext<string[]>(NO_REACTORS);

  private get maxAvatars(): number {
    const count = Math.trunc(Number(this.config.maxAvatars));
    return Number.isFinite(count) && count > 0 ? Math.min(count, 20) : 8;
  }

  private readonly Avatar = ({ userId }: { userId: string }) => {
    const { Avatar } = this.api.elements;
    return (
      <span className="slick-wr__av" aria-hidden="true">
        <Avatar
          userId={userId}
          size={16}
          isInteractive={false}
          showCard={false}
          showTooltip={false}
          tabIndex={-1}
          ariaHidden="true"
        />
      </span>
    );
  };

  private readonly Reactors = () => {
    const users = React.useContext(this.ReactorsContext);
    if (!users.length) return null;

    const shown = users.slice(0, this.maxAvatars);
    const rest = users.length - shown.length;
    return (
      <span className="slick-wr">
        {shown.map((userId) => (
          <this.Avatar key={userId} userId={userId} />
        ))}
        {rest > 0 && <span className="slick-wr__more">+{rest}</span>}
      </span>
    );
  };

  start() {
    this.api.setStyle(`
      .slick-wr {
        display: inline-flex;
        align-items: center;
        margin-left: 4px;
        vertical-align: middle;
        pointer-events: none;
      }
      /* Slack shrinks a pressed pill, which on a wide one moves its edges off the pointer and drops the click. */
      .c-reaction:has(> .slick-wr):active {
        transform: none;
      }
      .slick-wr__av {
        display: flex;
        box-sizing: content-box;
        line-height: 0;
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        margin-left: -5px;
        border-radius: 50%;
        overflow: hidden;
        /* Matched to the pill, so overlapping avatars stay separated. */
        border: 1px solid var(--dt_color-surf-pry);
        background-color: var(--dt_color-surf-pry);
      }
      .slick-wr__av .c-avatar,
      .slick-wr__av .c-base_icon__width_only_container,
      .slick-wr__av img {
        display: block;
        width: 100% !important;
        height: 100% !important;
      }
      .slick-wr__av img {
        object-fit: contain;
      }
      .slick-wr__av:first-child {
        margin-left: 0;
      }
      .slick-wr__more {
        margin-left: 3px;
        font-size: 11px;
        font-weight: 700;
        line-height: 1;
      }
    `);

    this.api.patchComponent<ReactionProps>('Reaction', (Original) => (props) => (
      <this.ReactorsContext.Provider value={props.users ?? NO_REACTORS}>
        <Original {...props} />
      </this.ReactorsContext.Provider>
    ));

    this.api.patchComponent<ButtonProps>(
      'UnstyledButton',
      (Original) => (props) =>
        props['data-qa'] === 'reactji' ? (
          <Original {...props}>
            {props.children}
            <this.Reactors />
          </Original>
        ) : (
          <Original {...props} />
        ),
    );
  }
}
