import { POOR_PING_MS, type ConnectionHealth, type PingSample } from '../media/mediaSession.ts';
import { useCallState, useHuddleUi } from './context.ts';

type Signal = ConnectionHealth | 'reconnecting';

const SIGNAL_LABEL: Record<Signal, string> = {
  good: 'Good connection',
  poor: 'Weak connection',
  bad: 'Poor connection',
  reconnecting: 'Reconnecting…',
};

const GRAPH_WIDTH = 220;
const GRAPH_HEIGHT = 64;
const GRAPH_PAD = 6;

function PingGraph({ samples, signal }: { samples: PingSample[]; signal: Signal }) {
  const plotHeight = GRAPH_HEIGHT - GRAPH_PAD * 2;
  const peak = samples.reduce((max, sample) => Math.max(max, sample.ms), 0);
  const scaleMax = Math.max(40, Math.ceil(peak / 20) * 20);
  const yOf = (ms: number) => (GRAPH_PAD + plotHeight * (1 - Math.min(ms, scaleMax) / scaleMax)).toFixed(1);
  const points =
    samples.length === 1
      ? `0,${yOf(samples[0].ms)} ${GRAPH_WIDTH},${yOf(samples[0].ms)}`
      : samples
          .map((sample, index) => `${((index / (samples.length - 1)) * GRAPH_WIDTH).toFixed(1)},${yOf(sample.ms)}`)
          .join(' ');
  const gridLines = [GRAPH_PAD, GRAPH_PAD + plotHeight / 2, GRAPH_PAD + plotHeight];
  return (
    <div className="sbh-ping-graph">
      <svg viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        {gridLines.map((y) => (
          <line key={y} x1="0" y1={y} x2={GRAPH_WIDTH} y2={y} className="sbh-ping-grid" />
        ))}
        {samples.length > 0 && <polyline points={points} className={`sbh-ping-line sbh-ping-line--${signal}`} />}
      </svg>
      <span className="sbh-ping-axis sbh-ping-axis--top">{scaleMax}</span>
      <span className="sbh-ping-axis sbh-ping-axis--mid">{Math.round(scaleMax / 2)}</span>
      <span className="sbh-ping-axis sbh-ping-axis--bot">0</span>
    </div>
  );
}

/** Signal bars for the call header; hovering or focusing them shows your ping and the huddle's region. */
export function SignalIndicator() {
  const { call } = useHuddleUi();
  const state = useCallState();
  const samples = React.useSyncExternalStore(call.pings.subscribe, call.pings.get);
  const signal: Signal = state.reconnecting ? 'reconnecting' : state.connectionHealth;
  const label = SIGNAL_LABEL[signal];
  const last = samples.at(-1)?.ms ?? null;
  const average = samples.length
    ? Math.round(samples.reduce((sum, sample) => sum + sample.ms, 0) / samples.length)
    : null;
  return (
    <span className="sbh-signal-wrap" tabIndex={0} aria-label={last === null ? label : `${label}, ${last} ms ping`}>
      <span className={`sbh-signal sbh-signal--${signal}`} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <div className="sbh-signal-popover" role="tooltip">
        <PingGraph samples={samples} signal={signal} />
        <div className="sbh-signal-title">
          <strong>{state.mediaRegion || label}</strong>
          {state.mediaRegion && <span className={`sbh-signal-status sbh-signal-status--${signal}`}>{label}</span>}
        </div>
        <div className="sbh-signal-stats">
          <div>
            Average ping: <strong>{average === null ? '—' : `${average} ms`}</strong>
          </div>
          <div>
            Last ping: <strong>{last === null ? '—' : `${last} ms`}</strong>
          </div>
        </div>
        <p className="sbh-signal-note">
          {signal === 'reconnecting'
            ? 'Your connection dropped. Trying to reconnect…'
            : `You may notice delayed audio at ${POOR_PING_MS} ms or higher.`}
        </p>
      </div>
    </span>
  );
}
