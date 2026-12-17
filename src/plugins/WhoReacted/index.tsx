// Show who reacted, inside each reaction pill. The ids arrive as
// Reaction's props.users, but the pill is its UnstyledButton, so a context
// carries them across.

import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

type ReactionProps = { users?: string[] };
type ButtonProps = { 'data-qa'?: string; children?: React.ReactNode };
type Member = { isUnknown?: boolean; isNonExistent?: boolean; profile?: Record<string, unknown> };

/** Stable identity, so context consumers do not re-render for an empty list. */
const NO_REACTORS: string[] = [];

/** Slack's 16px avatar images as `1x\t2x` lines: a primitive, so the store selector's result stays stable. */
function avatarImages(members: (Member | undefined)[]): string {
  return members
    .map((member) => {
      const profile = member && !member.isUnknown && !member.isNonExistent ? member.profile : undefined;
      const src = profile?.image_24 || profile?.image_32 || profile?.image_48;
      return typeof src === 'string' ? `${src}\t${typeof profile?.image_32 === 'string' ? profile.image_32 : ''}` : '';
    })
    .join('\n');
}

export default class WhoReacted extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['members', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private readonly ReactorsContext = React.createContext<string[]>(NO_REACTORS);

  private get maxAvatars(): number {
    const count = Math.trunc(Number(this.config.maxAvatars));
    return Number.isFinite(count) && count > 0 ? Math.min(count, 20) : 8;
  }

  // One store subscription per pill, instead of one connected Slack Avatar per reactor.
  private readonly Reactors = () => {
    const users = React.useContext(this.ReactorsContext);
    const max = this.maxAvatars;
    const shown = React.useMemo(() => users.slice(0, max), [users, max]);
    const images =
      this.api.redux.useReduxState((state) =>
        avatarImages(shown.map((id) => this.api.members.readMember(state, id) as Member | undefined)),
      ) ?? '';
    const pairs = images.split('\n');

    React.useEffect(() => {
      shown.forEach((userId, index) => {
        if (!pairs[index]) void this.api.members.getMember(userId);
      });
    }, [shown, images]);

    if (!shown.length) return null;
    const rest = users.length - shown.length;
    return (
      <span className="slick-wr">
        {shown.map((userId, index) => {
          const [src, src2x] = (pairs[index] ?? '').split('\t');
          return (
            <span key={userId} className="slick-wr__av" aria-hidden="true">
              {src && <img src={src} srcSet={src2x ? `${src2x} 2x` : undefined} alt="" />}
            </span>
          );
        })}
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
      .slick-wr__av img {
        display: block;
        /* Positioned like Slack's avatar, so each one still paints over the previous one's border. */
        position: relative;
        width: 100%;
        height: 100%;
        object-fit: contain;
        background-color: var(--dt_color-base-ter);
      }
      .slick-wr__av:empty {
        background-color: var(--dt_color-base-ter);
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
