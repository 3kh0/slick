import { CallLogPanel } from './CallLogPanel.tsx';
import { useCallState, useHuddleUi } from './context.ts';

/** Why joining failed or the call dropped, in place of the call. */
export function CallFailure() {
  const { call } = useHuddleUi();
  const { message, canRetry, removed } = useCallState();
  const [logs, setLogs] = React.useState(false);
  return (
    <div className="sbh-failure" role="alert">
      <p>{message}</p>
      <div className="sbh-failure-actions">
        {canRetry && (
          <button type="button" className="sbh-text-button sbh-text-button--active" onClick={() => void call.retry()}>
            {removed ? 'Join again' : 'Try again'}
          </button>
        )}
        <button type="button" className="sbh-text-button" onClick={call.dismiss}>
          Close
        </button>
        {!removed && (
          <button type="button" className="sbh-text-button" aria-expanded={logs} onClick={() => setLogs(!logs)}>
            {logs ? 'Hide logs' : 'Show logs'}
          </button>
        )}
      </div>
      {logs && !removed && <CallLogPanel log={call.log} />}
    </div>
  );
}
