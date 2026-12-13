import { Conditions, summarize } from './conditions.tsx';
import { directory, type Directory } from './picker.tsx';
import { actions, compile, describe, encode, makeRule, type Rule } from './rules.ts';
import { Tester } from './tester.tsx';
import { Button, Check, Icon, IconButton, Select, Switch } from './ui.tsx';
import type { State } from './message.ts';

function RuleForm({ rule, update, lookup }: { rule: Rule; update: (rule: Rule) => void; lookup: Directory }) {
  return (
    <div className="nr-form">
      <label className="nr-field">
        <span className="nr-label">
          Name <span className="nr-optional">(optional)</span>
        </span>
        <input
          className="c-input_text"
          placeholder="Mute deploy bots"
          maxLength={100}
          value={rule.name}
          onChange={(e) => update({ ...rule, name: e.target.value })}
        />
      </label>
      <div className="nr-field">
        <span className="nr-label">When</span>
        <Conditions group={rule.when} change={(when) => update({ ...rule, when })} lookup={lookup} />
      </div>
      <div className="nr-field">
        <span className="nr-label">Then</span>
        <div className="nr-row">
          <Select
            label="Action"
            value={rule.action}
            options={actions}
            change={(action) => update({ ...rule, action: action as Rule['action'] })}
          />
          {rule.action !== 'hide' && (
            <Check checked={rule.silent} change={(silent) => update({ ...rule, silent })}>
              Without sound
            </Check>
          )}
        </div>
        {rule.action !== 'hide' && (
          <Check checked={rule.stop} change={(stop) => update({ ...rule, stop })}>
            Skip the rules below
          </Check>
        )}
      </div>
    </div>
  );
}

function outcome(rule: Rule) {
  return describe(rule) + (rule.action !== 'hide' && !rule.stop ? ' · then keep checking' : '');
}

const DELAY = 500;
const noop = () => {};

function problemOf(rule: Rule) {
  try {
    compile([rule]);
    return '';
  } catch (failure) {
    return failure instanceof Error ? failure.message.replace(/^Rule 1 · /, '') : 'Invalid rule.';
  }
}

type Status = { kind: 'idle' | 'saving' | 'saved' | 'invalid' | 'failed'; text?: string };
type Props = { initial: Rule[]; state: State; save: (json: string) => Promise<boolean>; draft?: Rule; error?: string };

export function Editor({ initial, state, save, draft, error }: Props) {
  const [lookup] = React.useState(() => directory(state));
  const [rules, set] = React.useState(draft ? [draft] : initial);
  const [editing, edit] = React.useState(-1);
  const [testing, test] = React.useState(false);
  const [problem, warn] = React.useState('');
  const [busy, pending] = React.useState(false);
  const [drag, setDrag] = React.useState(-1);
  const [target, drop] = React.useState(-1);
  const [status, setStatus] = React.useState<Status>({ kind: 'idle' });
  const sent = React.useRef(JSON.stringify(initial));
  const ours = React.useRef(new Set([sent.current]));
  const seq = React.useRef(0);
  const flush = React.useRef(noop);

  // Our own saves come back as new `initial` arrays; only someone else's change replaces the draft.
  React.useEffect(() => {
    if (draft) return;
    const json = JSON.stringify(initial);
    if (ours.current.has(json)) return;
    ours.current = new Set([json]);
    sent.current = json;
    set(initial);
    edit(-1);
    setStatus({ kind: 'idle' });
  }, [initial, draft]);

  React.useEffect(() => {
    flush.current = noop;
    if (draft || JSON.stringify(rules) === sent.current) return;
    let json: string;
    try {
      json = encode(rules);
    } catch (failure) {
      setStatus({ kind: 'invalid', text: failure instanceof Error ? failure.message : String(failure) });
      return;
    }
    setStatus({ kind: 'saving' });
    const run = () => {
      flush.current = noop;
      sent.current = json;
      ours.current.add(json);
      const id = ++seq.current;
      save(json).then(
        (ok) =>
          id === seq.current && setStatus(ok ? { kind: 'saved' } : { kind: 'failed', text: 'Could not save rules.' }),
        (failure) => id === seq.current && setStatus({ kind: 'failed', text: String(failure?.message ?? failure) }),
      );
    };
    const timer = setTimeout(run, DELAY);
    flush.current = () => {
      clearTimeout(timer);
      run();
    };
    return () => clearTimeout(timer);
  }, [rules, draft]);

  React.useEffect(() => () => flush.current(), []);

  function update(index: number, rule?: Rule) {
    const copy = rules.slice();
    if (rule) copy[index] = rule;
    else {
      copy.splice(index, 1);
      edit(-1);
    }
    set(copy);
    warn('');
  }
  function add() {
    update(rules.length, makeRule());
    edit(rules.length);
  }
  function move(index: number, to: number) {
    if (index < 0 || to < 0 || index === to || to >= rules.length) return;
    const copy = rules.slice();
    copy.splice(to, 0, ...copy.splice(index, 1));
    set(copy);
    edit(editing === index ? to : -1);
  }
  async function create() {
    pending(true);
    try {
      if (!(await save(encode([...rules, ...initial])))) warn('Could not save the rule. Try again.');
    } catch (failure) {
      warn(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending(false);
    }
  }
  async function overwrite() {
    try {
      const json = encode(rules);
      ours.current.add(json);
      sent.current = json;
      setStatus((await save(json)) ? { kind: 'saved' } : { kind: 'failed', text: 'Could not save rules.' });
    } catch (failure) {
      setStatus({ kind: 'failed', text: failure instanceof Error ? failure.message : String(failure) });
    }
  }
  return (
    <fieldset className={draft ? 'slick-nr slick-nr--draft' : 'slick-nr'} disabled={draft && busy}>
      {draft ? (
        <>
          <p className="nr-hint">This rule runs before your other rules. Adjust it, then create it.</p>
          <RuleForm rule={rules[0]} update={(next) => update(0, next)} lookup={lookup} />
        </>
      ) : (
        <>
          <div className="nr-head">
            <p className="nr-hint">
              Each message alert goes through these rules from top to bottom. Calls and huddles aren't affected.
            </p>
            {rules.length > 0 && (
              <div className="nr-row">
                <Button icon="play" aria-pressed={testing} onClick={() => test(!testing)}>
                  {testing ? 'Close test' : 'Test'}
                </Button>
                <Button icon="plus" onClick={add}>
                  Add rule
                </Button>
              </div>
            )}
          </div>
          {testing && rules.length > 0 && <Tester rules={rules} lookup={lookup} state={state} />}
          {rules.length ? (
            <div className="nr-list">
              {rules.map((rule, i) => {
                const summary = summarize(rule.when, lookup);
                const open = editing === i;
                const issue = problemOf(rule);
                return (
                  <div
                    className="nr-rule"
                    data-target={target === i && drag !== i}
                    data-off={!rule.enabled}
                    key={i}
                    onDragOver={(e) => {
                      if (drag < 0) return;
                      e.preventDefault();
                      drop(i);
                    }}
                    onDrop={(e) => {
                      if (drag < 0) return;
                      e.preventDefault();
                      move(drag, i);
                      setDrag(-1);
                      drop(-1);
                    }}
                  >
                    <div className="nr-rule-head">
                      <span
                        draggable
                        className="nr-grip"
                        title="Drag to reorder"
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-slick-notification-rule', String(i));
                          e.dataTransfer.effectAllowed = 'move';
                          setDrag(i);
                        }}
                        onDragEnd={() => {
                          setDrag(-1);
                          drop(-1);
                        }}
                      >
                        <Icon name="drag" />
                      </span>
                      <Switch
                        checked={rule.enabled}
                        label={(rule.enabled ? 'Turn off ' : 'Turn on ') + (rule.name || 'rule ' + (i + 1))}
                        change={(enabled) => update(i, { ...rule, enabled })}
                      />
                      <button
                        type="button"
                        className="c-button-unstyled nr-rule-text"
                        aria-expanded={open}
                        onClick={() => edit(open ? -1 : i)}
                      >
                        <span className="nr-rule-name">{rule.name || summary || 'New rule'}</span>
                        {issue ? (
                          <span className="nr-rule-detail nr-warning">Not saved: {issue}</span>
                        ) : (
                          <span className="nr-rule-detail">
                            {rule.name && summary ? summary + ' → ' + outcome(rule) : outcome(rule)}
                          </span>
                        )}
                      </button>
                      <span className="nr-tools">
                        <IconButton icon="arrow-up" label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} />
                        <IconButton
                          icon="arrow-down"
                          label="Move down"
                          disabled={i === rules.length - 1}
                          onClick={() => move(i, i + 1)}
                        />
                        <IconButton icon="trash" label="Delete rule" onClick={() => update(i)} />
                      </span>
                      <span className="nr-chevron" data-open={open} aria-hidden>
                        <Icon name="caret-right" />
                      </span>
                    </div>
                    {open && <RuleForm rule={rule} update={(next) => update(i, next)} lookup={lookup} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="nr-empty">
              <span>No rules yet, so Slack shows message alerts as usual.</span>
              <Button icon="plus" onClick={add}>
                Add a rule
              </Button>
            </div>
          )}
        </>
      )}
      {draft ? (
        <>
          {problem && (
            <div role="alert" className="nr-error">
              {problem}
            </div>
          )}
          <div className="nr-footer">
            <Button kind="primary" onClick={create}>
              {busy ? 'Saving…' : 'Create rule'}
            </Button>
          </div>
        </>
      ) : error && status.kind !== 'saved' ? (
        <div role="alert" className="nr-error nr-footer">
          <span className="nr-grow">{error}</span>
          <Button kind="primary" onClick={overwrite}>
            Save these rules
          </Button>
        </div>
      ) : (
        <div className="nr-status" aria-live="polite" data-kind={status.kind}>
          {status.kind === 'saving' && 'Saving…'}
          {status.kind === 'saved' && 'Saved'}
          {status.kind === 'invalid' && 'Changes not saved. ' + status.text}
          {status.kind === 'failed' && status.text + ' Your last saved rules are still in use.'}
        </div>
      )}
    </fieldset>
  );
}
