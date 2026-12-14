import { summarize } from './conditions.tsx';
import { conversation, mentions, workspaceIds, type State } from './message.ts';
import { Picker, type Directory } from './picker.tsx';
import { choices, compile, type Decision, type Rule, type Sample, type Trace } from './rules.ts';
import { Check, Select } from './ui.tsx';

const verdicts: Record<Decision['action'], string> = {
  show: 'Shown as usual',
  hide: 'Hidden',
  redact: 'Shown without the message',
  private: 'Shown without any details',
};

export function Tester({ rules, lookup, state }: { rules: Rule[]; lookup: Directory; state: State }) {
  const [sample, set] = React.useState<Sample>(() => ({
    sender: '',
    channel: '',
    channelName: '',
    workspace: workspaceIds(state),
    text: '',
    conversation: 'public',
    author: ['person'],
    kind: [],
    mention: [],
  }));
  const check = React.useMemo(() => {
    try {
      return compile(rules);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, [rules]);
  const detected = mentions(sample.text, state.bootData?.user_id);
  const kind = sample.text.trim() && !sample.kind.includes('text') ? [...sample.kind, 'text'] : sample.kind;
  const trace: Trace[] = [];
  const result =
    typeof check === 'function' && check({ ...sample, kind, mention: [...sample.mention, ...detected] }, trace);
  const matched = rules.filter((_, i) => trace[i] === 'Matched');
  const toggle = (field: 'author' | 'mention' | 'kind', id: string, on: boolean) =>
    set({ ...sample, [field]: on ? [...sample[field], id] : sample[field].filter((v) => v !== id) });

  return (
    <section className="nr-tester" aria-label="Test a message">
      <div className="nr-row">
        <span className="nr-label">Test a message</span>
        <span className="nr-hint">Nothing is sent or saved.</span>
      </div>
      <div className="nr-grid">
        <div className="nr-field">
          <span className="nr-label">From</span>
          <Picker
            field="sender"
            lookup={lookup}
            value={sample.sender}
            change={(sender) => set({ ...sample, sender, author: sender.startsWith('B') ? ['bot'] : ['person'] })}
          />
        </div>
        <div className="nr-field">
          <span className="nr-label">In</span>
          <Picker
            field="channel"
            lookup={lookup}
            value={sample.channel}
            change={(channel) => {
              const info = state.channels?.[channel];
              set({
                ...sample,
                channel,
                channelName: info?.name ?? '',
                conversation: conversation(channel, info) || 'public',
              });
            }}
          />
        </div>
      </div>
      <textarea
        className="c-input_text nr-textarea"
        rows={2}
        placeholder="Type a message to test"
        aria-label="Message"
        value={sample.text}
        onChange={(e) => set({ ...sample, text: e.target.value })}
      />
      <details className="nr-more">
        <summary className="nr-link">More details</summary>
        <div className="nr-grid">
          <div className="nr-field">
            <span className="nr-label">Conversation</span>
            <Select
              label="Conversation"
              value={sample.conversation}
              options={choices.conversation}
              change={(next) => set({ ...sample, conversation: next })}
            />
          </div>
          <div className="nr-field">
            <span className="nr-label">Channel name</span>
            <input
              className="c-input_text"
              aria-label="Channel name"
              value={sample.channelName}
              onChange={(e) => set({ ...sample, channelName: e.target.value })}
            />
          </div>
          <div className="nr-field">
            <span className="nr-label">Workspace</span>
            <Picker
              field="workspace"
              lookup={lookup}
              value={sample.workspace[0] ?? ''}
              change={(id) => set({ ...sample, workspace: id ? [id] : [] })}
            />
          </div>
        </div>
        {(
          [
            ['author', 'Sent by'],
            ['mention', 'Mentions'],
            ['kind', 'Includes'],
          ] as const
        ).map(([field, title]) => (
          <div key={field} className="nr-row">
            <span className="nr-label nr-inline-label">{title}</span>
            {Object.entries(choices[field]).map(([id, label]) => {
              const auto = (field === 'mention' && detected.includes(id)) || (field === 'kind' && kind.includes(id));
              return (
                <Check
                  key={id}
                  checked={sample[field].includes(id) || auto}
                  disabled={auto && !sample[field].includes(id)}
                  change={(on) => toggle(field, id, on)}
                >
                  {label}
                </Check>
              );
            })}
          </div>
        ))}
      </details>
      <div className="nr-result" aria-live="polite">
        {result ? (
          <>
            <strong>{verdicts[result.action] + (result.silent ? ', without sound' : '')}</strong>
            <span className="nr-hint">
              {matched.length
                ? 'Matched ' +
                  matched.map((rule) => rule.name || summarize(rule.when, lookup) || 'New rule').join(', then ')
                : 'No rules matched.'}
            </span>
          </>
        ) : (
          <span className="nr-hint">Finish your rules to test them. {String(check)}</span>
        )}
      </div>
    </section>
  );
}
