import { SlickPlugin } from '$slick';
import { changeMembership } from './membership.ts';
import * as meta from './meta.ts';

type Group = {
  id: string;
  team_id?: string;
  users?: string[];
  hasFetchedMembers?: boolean;
  auto_type?: string;
  is_idp_group?: boolean;
  is_org_level?: boolean;
  is_membership_locked?: boolean;
};
type ActionBarProps = {
  groupId?: string;
  userGroup?: Group;
  isActive?: boolean;
  canUserEditUserGroups?: boolean;
  canUserCreateUserGroups?: boolean;
};

export default class UserGroupMembership extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = ['elements', 'members', 'redux'] as const;

  private readonly pending = new Set<string>();

  private readonly MembershipButton = ({ group }: { group: Group }) => {
    const { Button } = this.api.elements;
    const userId = this.api.members.getCurrentMemberId();
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const [member, setMember] = React.useState<boolean>();
    React.useEffect(() => setMember(undefined), [group.users, userId]);
    const mounted = React.useRef(true);
    React.useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
      };
    }, []);
    const isMember = member ?? (group.hasFetchedMembers ? group.users?.includes(userId ?? '') : undefined);

    React.useEffect(() => {
      if (!userId || isMember !== undefined) return;
      let active = true;
      void this.readMembers(group)
        .then((users) => {
          if (active && this.api.isActive()) setMember(users.includes(userId));
        })
        .catch(() => {
          if (active && this.api.isActive()) setError('Could not load membership. Reopen this panel to try again.');
        });
      return () => {
        active = false;
      };
    }, [group.id, userId, isMember]);

    const onClick = async () => {
      if (!userId || isMember === undefined || this.pending.has(group.id) || !this.api.isActive()) return;
      this.pending.add(group.id);
      setBusy(true);
      setError('');
      try {
        await changeMembership(
          userId,
          !isMember,
          () => this.readMembers(group),
          async (users) => {
            await this.api.redux.dispatchThunk('bulkEditUserGroupMembers', {
              groupId: group.id,
              teamId: group.team_id,
              users,
              reason: 'slick-user-group-membership',
            });
          },
          () => this.api.isActive() && mounted.current,
        );
        if (this.api.isActive() && mounted.current) setMember(!isMember);
      } catch (cause) {
        if (this.api.isActive() && mounted.current) {
          setError(
            cause instanceof Error && cause.message.startsWith('Slack does not allow')
              ? cause.message
              : 'Could not update membership. Check your permissions and try again.',
          );
        }
      } finally {
        this.pending.delete(group.id);
        if (this.api.isActive() && mounted.current) setBusy(false);
      }
    };

    return (
      <div className="slick-ug-membership">
        <Button
          type="outline"
          disabled={!userId || isMember === undefined || busy}
          onClick={() => void onClick()}
          data-slick-user-group-membership
          aria-busy={busy}
        >
          {busy
            ? isMember
              ? 'Leaving…'
              : 'Joining…'
            : isMember === undefined
              ? 'Loading…'
              : isMember
                ? 'Leave group'
                : 'Join group'}
        </Button>
        {error && (
          <span role="alert" className="slick-ug-membership-error">
            {error}
          </span>
        )}
      </div>
    );
  };

  private async readMembers(group: Group): Promise<string[]> {
    const result = await this.api.userAPI<{ users: string[] }>(
      'usergroups.users.list',
      {
        usergroup: group.id,
        ...(group.team_id ? { team_id: group.team_id } : {}),
      },
      { signal: this.api.signal },
    );
    if (!Array.isArray(result.users)) throw new Error('Missing member list');
    return result.users;
  }

  start() {
    this.api.setStyle(`
      .slick-ug-actions { display: flex; align-items: start; gap: 8px; }
      .slick-ug-actions > .p-user_group_details__actions { flex: 1; min-width: 0; }
      .slick-ug-actions .p-user_group_details__button--edit,
      .slick-ug-actions .p-user_group_details__channel--edit { min-width: 0; }
      .slick-ug-membership { flex-shrink: 0; }
      .slick-ug-membership-error { display: block; max-width: 180px; margin-top: 4px; font-size: 12px; color: var(--dt_color-txt-danger); }
    `);
    this.api.patchComponent<ActionBarProps>('UserGroupsDetailsActionBar', (Original) => (props) => {
      const group = props.userGroup;
      if (
        !group?.id ||
        !props.isActive ||
        !(props.canUserEditUserGroups || props.canUserCreateUserGroups) ||
        group.auto_type ||
        group.is_idp_group ||
        group.is_org_level ||
        group.is_membership_locked
      ) {
        return <Original {...props} />;
      }
      return (
        <div className="slick-ug-actions">
          <this.MembershipButton key={group.id} group={group} />
          <Original {...props} />
        </div>
      );
    });
  }
}
