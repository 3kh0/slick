import { HUDDLE_TOPIC_MAX_LENGTH } from '../huddleTopic.ts';
import { useCallState, useHuddleUi } from './context.ts';
import type { DialogHandle } from './dialogs.ts';
import { Icon } from './icons.tsx';

export function HuddleTopic({ handle }: { handle: React.Ref<DialogHandle> }) {
  const { call, useTopic, setTopic } = useHuddleUi();
  const state = useCallState();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const current = useTopic();
  const [topic, setTopicText] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [errorMessage, setError] = React.useState('');
  const busy = React.useRef(false);
  const roomId = React.useRef('');
  const close = () => {
    dialog.current?.close();
    setOpen(false);
  };

  React.useEffect(() => {
    if (open && (state.status !== 'connected' || state.roomId !== roomId.current)) close();
  }, [state.status, state.roomId]);

  const trimmed = topic.trim();
  const save = async () => {
    if (busy.current || trimmed === current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      await setTopic(roomId.current, trimmed);
      close();
    } catch (error) {
      setError(`Couldn't change the topic: ${(error as Error).message}`);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  React.useImperativeHandle(handle, () => ({
    open: () => {
      const latest = call.state.get();
      if (latest.status !== 'connected' || !latest.roomId) return;
      roomId.current = latest.roomId;
      setTopicText(current);
      setError('');
      setOpen(true);
      dialog.current?.setAttribute('closedby', 'any');
      dialog.current?.showModal();
      input.current?.focus();
    },
  }));

  return (
    <>
      <dialog ref={dialog} className="sbh-topic" aria-labelledby={`${id}-title`} onClose={() => setOpen(false)}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <header className="sbh-invite-heading">
            <h2 id={`${id}-title`}>{current ? 'Edit topic' : 'Add a topic'}</h2>
            <button type="button" className="sbh-invite-close" aria-label="Close topic editor" onClick={close}>
              <Icon name="x" />
            </button>
          </header>
          <input
            ref={input}
            autoFocus
            type="text"
            className="sbh-topic-input"
            aria-label="Huddle topic"
            placeholder="What is this huddle about?"
            maxLength={HUDDLE_TOPIC_MAX_LENGTH}
            value={topic}
            disabled={saving}
            onChange={(event) => {
              setTopicText(event.currentTarget.value);
              setError('');
            }}
          />
          <div className="sbh-invite-feedback" aria-live="polite">
            {errorMessage && <p role="alert">{errorMessage}</p>}
          </div>
          <footer className="sbh-invite-actions">
            <button
              type="button"
              className="c-button c-button--outline c-button--medium sbh-text-button"
              onClick={close}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="c-button c-button--primary c-button--medium sbh-text-button sbh-invite-send"
              disabled={saving || trimmed === current}
            >
              {saving ? 'Saving…' : current ? (trimmed ? 'Save' : 'Clear topic') : 'Add'}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
