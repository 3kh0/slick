import { HUDDLE_TOPIC_MAX_LENGTH } from '../huddleTopic.ts';
import { useCallState, useHuddleUi } from './context.ts';
import type { DialogHandle } from './dialogs.ts';
import { Icon } from './icons.tsx';

export function HuddleTopic({ handle }: { handle: React.Ref<DialogHandle> }) {
  const { call, loadTopic, setTopic } = useHuddleUi();
  const state = useCallState();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const [current, setCurrent] = React.useState('');
  const [topic, setTopicText] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [errorMessage, setError] = React.useState('');
  const busy = React.useRef(false);
  const edited = React.useRef(false);
  const roomId = React.useRef('');
  const close = () => {
    dialog.current?.close();
    setOpen(false);
  };

  React.useEffect(() => {
    if (open && (state.status !== 'connected' || state.roomId !== roomId.current)) close();
  }, [state.status, state.roomId]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    loadTopic(roomId.current)
      .then((loaded) => {
        if (cancelled) return;
        setCurrent(loaded);
        if (!edited.current) setTopicText(loaded);
      })
      .catch((error: unknown) => {
        if (!cancelled) setError(`Couldn't load the current topic: ${(error as Error).message}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, loadTopic]);

  const trimmed = topic.trim();
  const save = async () => {
    if (busy.current || !trimmed || trimmed === current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      await setTopic(roomId.current, trimmed);
      setCurrent(trimmed);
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
      edited.current = false;
      setCurrent('');
      setTopicText('');
      setError('');
      setOpen(true);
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
            placeholder={loading ? 'Loading the current topic…' : 'What is this huddle about?'}
            maxLength={HUDDLE_TOPIC_MAX_LENGTH}
            value={topic}
            disabled={saving}
            onChange={(event) => {
              edited.current = true;
              setTopicText(event.currentTarget.value);
              setError('');
            }}
          />
          <div className="sbh-invite-feedback" aria-live="polite">
            {errorMessage && <p role="alert">{errorMessage}</p>}
          </div>
          <footer className="sbh-invite-actions">
            <button type="button" className="sbh-text-button" onClick={close}>
              Cancel
            </button>
            <button
              type="submit"
              className="sbh-text-button sbh-invite-send"
              disabled={saving || !trimmed || trimmed === current}
            >
              {saving ? 'Saving…' : current ? 'Save' : 'Add'}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
