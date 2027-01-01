import { SlickPlugin, type SlackMessage } from '$slick';
import { Card } from './Card.tsx';
import {
  coversReply,
  isAutoReply,
  matches,
  promptFor,
  resolveNotice,
  type Notice,
  type Person,
  type Prompt,
} from './mentions.ts';
import * as meta from './meta.ts';
import { style } from './style.ts';

type Row = { msg?: SlackMessage; channelId?: string; ts?: string };
type List = { channelId?: string; timestamps?: string[]; ref?: React.Ref<unknown> };
type InviteError = { user?: string; error?: string };
const key = ({ channel, ts }: SlackMessage) => `${channel}:${ts}`;

function keep<T>(map: Map<string, T>, id: string, value: T) {
  map.set(id, value);
  if (map.size > 50) map.delete(map.keys().next().value!);
}

export default class BetterMentions extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [
    'channels',
    'elements',
    'members',
    'messages',
    'modal',
    'react',
    'redux',
    'rtm',
  ] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = Object.keys(meta.settings);

  private notices = new Map<string, Notice>();
  private dismissed = new Set<string>();
  private hidden = new Set<string>();
  private pending = new Map<string, Prompt>();
  private replies = new Map<string, SlackMessage>();
  private listeners = new Set<() => void>();
  private subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private refresh() {
    for (const listener of this.listeners) listener();
  }

  start() {
    this.api.setStyle(style);
    // Uploads and scheduled messages never go through sendMessage.
    this.api.rtm.on('message', (msg) => {
      if (msg.is_ephemeral || isAutoReply(msg)) this.observe(msg);
      else if (msg.user === this.api.members.getCurrentMemberId())
        void this.sent(msg).catch(() => {
          if (!this.api.signal.aborted) this.log('Could not check mentions.');
        });
    });
    this.patchTimeline();
    this.patchRows();
  }

  private patchTimeline() {
    // A null message still leaves a focusable, zero-height item in Slack's virtual list.
    this.api.patchComponent<List>('BaseMessageList', (Original) => (props) => {
      const { channelId, timestamps } = props;
      const size = React.useSyncExternalStore(this.subscribe, () => this.hidden.size);
      const visible = React.useMemo(() => {
        if (!size || !channelId || !Array.isArray(timestamps)) return timestamps;
        const kept = timestamps.filter((ts) => !this.hidden.has(key({ channel: channelId, ts })));
        return kept.length === timestamps.length ? timestamps : kept;
      }, [channelId, timestamps, size]);
      return <Original {...props} timestamps={visible} />;
    });
  }

  private patchRows() {
    const NoticeContext = this.api.react.createContext<Notice | undefined>(undefined);
    for (const name of ['MessageWrapper', 'ThreadReplyGeneric', 'ThreadRootGeneric']) {
      this.api.patchComponent<Row>(name, (Original) => (props) => {
        const { msg } = props;
        const id = key({ channel: msg?.channel ?? props.channelId, ts: msg?.ts ?? props.ts });
        const notice = React.useSyncExternalStore(this.subscribe, () =>
          this.hidden.has(id) ? null : this.dismissed.has(id) ? undefined : this.notices.get(id),
        );
        React.useEffect(() => {
          if (msg && (msg.is_ephemeral || isAutoReply(msg)))
            this.observe({ ...msg, channel: msg.channel ?? props.channelId, ts: msg.ts ?? props.ts });
        }, [msg, props.channelId, props.ts]);
        if (notice === null) return null;
        return (
          <NoticeContext.Provider value={notice}>
            <Original {...props} />
          </NoticeContext.Provider>
        );
      });
    }
    this.api.patchComponent<Row>('Blocks', (Original) => (props) => {
      const notice = React.useContext(NoticeContext);
      if (!notice || props.msg?.ts !== notice.ts) return <Original {...props} />;
      const id = key(notice);
      return (
        <>
          <Original {...props} />
          <Card
            key={id}
            api={this.api}
            notice={notice}
            expandMissing={this.config.expandMissing}
            expandAway={this.config.expandAway}
            dismiss={() => {
              this.dismissed.add(id);
              this.refresh();
            }}
            invite={(people) => void this.act(notice, people)}
            notify={() => void this.act(notice)}
          />
        </>
      );
    });
  }

  stop() {
    this.notices.clear();
    this.dismissed.clear();
    this.hidden.clear();
    this.pending.clear();
    this.replies.clear();
    this.refresh();
  }

  private async sent(msg: SlackMessage) {
    const id = key(msg);
    if (this.notices.has(id) || this.api.signal.aborted) return;
    const notice = await resolveNotice(this.api, msg);
    if (!notice || this.api.signal.aborted || this.notices.has(id)) return;
    this.notices.set(id, notice);
    for (const prompt of this.pending.values()) this.match(prompt);
    for (const reply of this.replies.values()) this.matchReply(reply);
    this.refresh();
  }

  private observe(msg: SlackMessage) {
    if (!msg.channel || !msg.ts || this.hidden.has(key(msg))) return;
    if (isAutoReply(msg)) {
      if (this.matchReply(msg)) this.refresh();
      else keep(this.replies, key(msg), msg);
      return;
    }
    const prompt = promptFor(msg);
    if (!prompt) return;
    if (this.match(prompt)) this.refresh();
    else keep(this.pending, key(prompt), prompt);
  }

  private matchReply(msg: SlackMessage) {
    if (![...this.notices.values()].some((n) => coversReply(n, msg))) return false;
    this.replies.delete(key(msg));
    this.hidden.add(key(msg));
    return true;
  }

  private match(prompt: Prompt) {
    const candidates = [...this.notices.values()].filter((n) => matches(n, prompt));
    if (candidates.length !== 1) return false;
    const notice = candidates[0];
    this.pending.delete(key(prompt));
    this.hidden.add(key(prompt));
    // Slack's notify callback targets the original set, even if we show a combined list.
    const native = notice.native ? { ...prompt, notify: undefined } : prompt;
    this.notices.set(key(notice), { ...notice, native });
    return true;
  }

  private async invite(channel: string, people: Person[]) {
    let errors: InviteError[] | undefined;
    try {
      ({ errors } = await this.api.userAPI<{ errors?: InviteError[] }>(
        'conversations.invite',
        { channel, users: people.map((p) => p.id).join(','), force: 'true' },
        { signal: this.api.signal },
      ));
    } catch (error) {
      errors = ((error as Error).cause as { errors?: InviteError[] } | undefined)?.errors;
      if (!errors?.length) throw error;
    }
    const failed = new Set(errors?.filter((e) => e.error !== 'already_in_channel').map((e) => e.user));
    // Slack leaves the user off some errors, so there is no telling who was added.
    if (failed.has(undefined)) throw new Error('Unknown invite result');
    return people.filter((p) => failed.has(p.id));
  }

  private async act(notice: Notice, people?: Person[]) {
    const { channel, native } = notice;
    const id = key(notice);
    if (!native || notice.busy || this.notices.get(id) !== notice) return;
    const targets = people ?? notice.missing;
    const info = this.api.channels.getCachedChannel(channel);
    if (!info || !targets.length) return;
    if (
      people
        ? !native.invite
        : !native.notify || info.is_private !== false || info.is_group || notice.added || notice.notified
    )
      return;
    const busy = { ...notice, busy: true };
    this.notices.set(id, busy);
    this.refresh();
    try {
      const count = targets.length;
      const title = people
        ? 'Add ' + (count === 1 ? targets[0].name : count + ' people') + ' to #' + info.name + '?'
        : 'Let ' + (count === 1 ? targets[0].name : count + ' people') + ' know?';
      const ok = await this.api.modal.confirm({
        title,
        body: (
          <>
            {people
              ? info.is_private
                ? 'They’ll get access to this private channel.'
                : 'They’ll be added to this channel.'
              : 'Slack will notify them that you mentioned them in #' + info.name + '.'}
            {count > 1 && (
              <div style={{ maxHeight: 180, overflow: 'auto', marginTop: 10 }}>
                {targets.map((p) => p.name).join(', ')}
              </div>
            )}
          </>
        ),
        confirmText: people ? 'Add' : 'Let them know',
      });
      if (!ok || this.api.signal.aborted || this.notices.get(id) !== busy) return;
      if (people) {
        const failed = await this.invite(channel, targets);
        const added = targets.filter((p) => !failed.includes(p));
        busy.missing = notice.missing.filter((p) => !added.includes(p));
        busy.added = (notice.added ?? 0) + added.length;
        if (failed.length)
          void this.api.modal.alert({
            title: 'Couldn’t add ' + (failed.length === 1 ? failed[0].name : failed.length + ' people'),
            body:
              failed.length === 1
                ? 'Slack didn’t allow them to be added to this channel.'
                : failed.map((p) => p.name).join(', '),
          });
      } else {
        const msg = this.api.messages.getRawMessage(channel, native.ts);
        const current = msg && promptFor(msg);
        if (!current || current.callback !== native.callback || !current.notify) throw Error('Notice expired');
        await this.api.redux.dispatchThunk('triggerAttachmentAction', {
          channelId: channel,
          messageTs: native.ts,
          attachmentId: current.attachmentId,
          actionId: current.notify,
          name: 'notify',
        });
        busy.notified = true;
      }
    } catch {
      if (!this.api.signal.aborted)
        void this.api.modal.alert({
          title: people ? 'Couldn’t add people to the channel' : 'Couldn’t notify people',
          body: people
            ? 'Some people may not have been added. Check your channel permissions and try again.'
            : 'Check your channel permissions and try again.',
        });
    } finally {
      if (this.notices.get(id) === busy) this.notices.set(id, { ...busy, busy: false });
      this.refresh();
    }
  }
}
