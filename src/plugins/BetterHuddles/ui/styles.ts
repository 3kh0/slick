export const CALL_WINDOW_CSS = `
.sbh-invite,
.sbh-topic {
  width: min(520px, calc(100vw - 32px));
  box-sizing: border-box;
  max-height: calc(100vh - 32px);
  overflow: auto;
  padding: 24px;
  border: 1px solid var(--sbh-control-bg);
  border-radius: 12px;
  background: var(--sbh-stage-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 12px 48px #0006;
  font: inherit;
}
.sbh-invite::backdrop, .sbh-topic::backdrop { background: #0008; }
.sbh-invite-heading { display: flex; align-items: start; justify-content: space-between; gap: 12px; }
.sbh-invite h2, .sbh-topic h2 { margin: 0; font-size: 22px; line-height: 1.3; }
.sbh-invite-description { opacity: .8; margin: 12px 0 16px; }
.sbh-invite-close, .sbh-invite-chip button {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  border: 0; border-radius: 4px; padding: 4px; background: transparent; color: inherit; cursor: pointer;
}
.sbh-invite-close:hover, .sbh-invite-chip button:hover { background: var(--sbh-control-hover); }
.sbh-invite-current { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; font-size: 13px; }
.sbh-invite-avatar-stack { display: inline-flex; padding-right: 5px; }
.sbh-invite-avatar-stack .sbh-invite-avatar { width: 24px; height: 24px; margin-right: -5px; border: 2px solid var(--sbh-stage-bg); }
.sbh-invite-avatar {
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; flex: none; border-radius: 6px; overflow: hidden; color: #fff; font-size: 12px;
}
.sbh-invite-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sbh-invite-search {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 6px;
  border: 1px solid var(--dt_color-otl-pry, #888); border-radius: 6px; cursor: text;
}
.sbh-invite-search:focus-within { outline: 2px solid var(--dt_color-content-hgl-1, #1d9bd1); outline-offset: 1px; }
.sbh-invite-search input {
  flex: 1 1 140px; min-width: 80px; width: 100%; padding: 5px; border: 0; outline: none;
  background: transparent; color: inherit; font: inherit;
}
.sbh-invite-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; border-radius: 4px; padding: 3px; background: var(--sbh-control-bg); font-size: 13px; }
.sbh-invite-chip > span:not(.sbh-invite-avatar) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-invite-chip .sbh-invite-avatar { width: 22px; height: 22px; border-radius: 3px; }
.sbh-invite-results-heading { font-size: 13px; margin: 20px 0 6px; opacity: .8; }
.sbh-invite-results { height: 240px; overflow-y: auto; margin: 0 -8px; }
.sbh-invite-results > p { padding: 0 8px; opacity: .8; }
.sbh-invite-person {
  display: flex; width: 100%; text-align: left; align-items: center; gap: 10px;
  padding: 8px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer;
}
.sbh-invite-person:hover, .sbh-invite-person--active { background: var(--sbh-control-hover); }
.sbh-invite-person:disabled { cursor: default; }
.sbh-invite-person-text { display: grid; min-width: 0; flex: 1; }
.sbh-invite-person-text > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-invite-person-text > span { font-size: 13px; opacity: .7; }
.sbh-invite-person-status { font-size: 12px; opacity: .7; }
.sbh-invite-check { width: 17px; height: 17px; flex: none; border: 1px solid var(--dt_color-otl-pry, #888); border-radius: 4px; text-align: center; line-height: 17px; }
.sbh-invite-check--selected { background: var(--dt_color-base-inv-hgl-1, #007a5a); color: #fff; border-color: transparent; }
.sbh-invite-feedback { min-height: 24px; margin: 12px 0; font-size: 13px; }
.sbh-invite-feedback p { margin: 0; }
.sbh-invite-feedback [role="alert"] { color: var(--dt_color-content-imp, #e891a4); }
.sbh-invite-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding-top: 16px; border-top: 1px solid var(--sbh-control-bg); }
.sbh-invite-copy { display: inline-flex; align-items: center; gap: 6px; margin-right: auto; padding: 6px 0; border: 0; background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
.sbh-invite .sbh-invite-send, .sbh-topic .sbh-invite-send { background: var(--dt_color-base-inv-hgl-1, #007a5a); color: #fff; }
.sbh-invite button:disabled, .sbh-topic button:disabled { opacity: .5; cursor: default; }
.sbh-topic-input {
  display: block; box-sizing: border-box; width: 100%; margin-top: 16px; padding: 10px;
  border: 1px solid var(--dt_color-otl-pry, #888); border-radius: 6px; background: transparent; color: inherit; font: inherit;
}
.sbh-topic-input:focus { outline: 2px solid var(--dt_color-content-hgl-1, #1d9bd1); outline-offset: 1px; }
.sbh-window {
  --sbh-stage-bg: var(--dt_color-base-pry, #1a1d21);
  --sbh-tile-bg: #000000;
  --sbh-pill-bg: var(--dt_color-base-sec, #f8f8f8);
  --sbh-pill-text: var(--dt_color-content-pry, #1d1c1d);
  --sbh-speaking-ring: var(--dt_color-content-hgl-1, #2bac76);
  --sbh-speaking-glow: var(--dt_color-surf-hgl-1, #2bac7640);
  --sbh-speaking-bars: var(--dt_color-content-hgl-1, #2bac76);
  --sbh-badge-bg: var(--dt_color-base-sec, #222529);
  --sbh-control-bg: var(--dt_color-surf-pry, #ffffff1f);
  --sbh-control-hover: var(--dt_color-surf-pry-hover, #ffffff33);
  --sbh-control-text: var(--dt_color-content-pry, #ffffff);
  --sbh-success: var(--dt_color-base-inv-hgl-1, #2bac76);
  --sbh-danger: var(--dt_color-base-inv-imp, #e01e5a);
  --sbh-log-bg: var(--dt_color-base-ter, #00000059);
  --sbh-radius: 12px;
  --sbh-tile-radius: 10px;

  position: fixed;
  /* Slack's rail is 1000 and earlier in the page; its menus and dialogs are 1000+ and portal in later. */
  z-index: 1000;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  box-sizing: border-box;
  overflow: hidden;
  border-radius: var(--sbh-radius);
  background: var(--sbh-stage-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.08);
  font-family: Slack-Lato, Lato, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 15px;
  line-height: 1.4;
}
.sbh-window--filled, .sbh-window:fullscreen {
  inset: 0;
  border-radius: 0;
  box-shadow: none;
}
.sbh-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 12px 16px;
  cursor: default;
  user-select: none;
  touch-action: none;
}
.sbh-window--filled .sbh-header, .sbh-window:fullscreen .sbh-header { cursor: default; }
.sbh-host[data-mac-desktop="true"] .sbh-window--filled:not(:fullscreen) .sbh-header {
  padding-left: 100px;
  -webkit-app-region: drag;
}
.sbh-header button { -webkit-app-region: no-drag; }
.sbh-window-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: var(--sbh-control-bg);
  color: inherit;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.sbh-window-switch:hover { background: var(--sbh-control-hover); }
.sbh-audio-devices { display: flex; flex-wrap: wrap; gap: 12px; }
.sbh-audio-device { display: grid; gap: 4px; min-width: 0; flex: 1 1 160px; }
.sbh-audio-device select { width: 100%; min-width: 0; }
.sbh-where {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 18px;
  font-weight: 900;
}
.sbh-where svg { flex: none; color: var(--sbh-success); }
.sbh-where-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-header-end { display: inline-flex; align-items: center; gap: 8px; min-width: 0; margin: -4px -8px -4px 0; }
.sbh-meta {
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  opacity: 0.75;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sbh-signal-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 4px;
  margin: -4px;
  border-radius: 6px;
  flex-shrink: 0;
  cursor: default;
  -webkit-app-region: no-drag;
}
.sbh-signal-wrap:focus-visible { outline: 2px solid var(--sbh-speaking-ring); outline-offset: 1px; }
.sbh-signal {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 12px;
}
.sbh-signal i {
  display: block;
  width: 3px;
  border-radius: 1px;
  background: currentColor;
  opacity: 0.25;
}
.sbh-signal i:nth-child(1) { height: 4px; }
.sbh-signal i:nth-child(2) { height: 8px; }
.sbh-signal i:nth-child(3) { height: 12px; }
.sbh-signal--good i { background: #2bac76; opacity: 1; }
.sbh-signal--poor i:nth-child(1),
.sbh-signal--poor i:nth-child(2) { background: #e8912d; opacity: 1; }
.sbh-signal--bad i:nth-child(1) { background: #e01e5a; opacity: 1; }
.sbh-signal--reconnecting i:nth-child(1) {
  background: #e01e5a;
  opacity: 1;
  animation: sbh-signal-pulse 1s ease-in-out infinite;
}
@keyframes sbh-signal-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.25; }
}
.sbh-signal-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  width: 248px;
  padding: 12px;
  border: 1px solid var(--dt_color-otl-pry, #ffffff2e);
  border-radius: 10px;
  background: var(--dt_color-base-sec, #222529);
  color: var(--sbh-control-text);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  display: none;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  white-space: normal;
  pointer-events: none;
}
.sbh-signal-wrap:hover .sbh-signal-popover,
.sbh-signal-wrap:focus-within .sbh-signal-popover {
  display: flex;
}
.sbh-ping-graph {
  position: relative;
  height: 64px;
  border-radius: 6px;
  background: var(--sbh-log-bg);
  overflow: hidden;
}
.sbh-ping-graph svg {
  display: block;
  width: 100%;
  height: 100%;
}
.sbh-ping-grid {
  stroke: currentColor;
  stroke-opacity: 0.12;
  stroke-width: 1;
}
.sbh-ping-line {
  fill: none;
  stroke: #2bac76;
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}
.sbh-ping-line--poor { stroke: #e8912d; }
.sbh-ping-line--bad,
.sbh-ping-line--reconnecting { stroke: #e01e5a; }
.sbh-ping-axis {
  position: absolute;
  right: 5px;
  font-size: 10px;
  line-height: 1;
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}
.sbh-ping-axis--top { top: 4px; }
.sbh-ping-axis--mid { top: 50%; transform: translateY(-50%); }
.sbh-ping-axis--bot { bottom: 4px; }
.sbh-signal-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}
.sbh-signal-status { font-size: 11px; font-weight: 600; }
.sbh-signal-status--good { color: #2bac76; }
.sbh-signal-status--poor { color: #e8912d; }
.sbh-signal-status--bad,
.sbh-signal-status--reconnecting { color: #e01e5a; }
.sbh-signal-stats {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}
.sbh-signal-note {
  margin: 0;
  font-size: 11px;
  opacity: 0.65;
}
.sbh-icon-button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.sbh-icon-button:hover { background: var(--sbh-control-bg); }
.sbh-body { min-height: 0; }
.sbh-stage {
  overflow: clip;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  display: flex;
  align-items: stretch;
  outline: none;
  width: 100%;
  height: 100%;
  padding: 12px;
}
.sbh-stage--stacked { flex-direction: column; }
.sbh-stage--left { flex-direction: row-reverse; }
.sbh-main-grid { flex: 1; min-width: 0; min-height: 0; position: relative; }
.sbh-grid-cell { position: absolute; }
.sbh-participant-strip { flex: none; min-width: 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.sbh-participant-strip--horizontal { flex-direction: row; overflow-x: auto; overflow-y: hidden; align-items: center; }
.sbh-share-expand { position: absolute; inset: 0; border: 0; padding: 0; background: transparent; color: white; cursor: zoom-in; }
.sbh-share-expand[aria-pressed="true"] { cursor: zoom-out; }
.sbh-share-size { border: 0; padding: 0; color: white; cursor: pointer; }
.sbh-share-expand span, .sbh-share-size { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 8px; background: #0009; }
.sbh-share-size { right: 42px; }
.sbh-share-size:hover { background: #000d; }
.sbh-share-expand:focus-visible { outline: 2px solid white; outline-offset: -3px; }
.sbh-stage-status { margin: 0; font-size: 18px; opacity: 0.8; }
.sbh-tile {
  position: relative;
  flex: none;
  margin: 0;
  overflow: hidden;
  border-radius: var(--sbh-tile-radius);
  background: var(--sbh-tile-bg);
  box-shadow: 0 0 0 0 transparent;
  transition: box-shadow 0.15s ease;
}
.sbh-tile--speaking {
  box-shadow: 0 0 0 3px var(--sbh-speaking-ring), 0 0 18px 4px var(--sbh-speaking-glow);
}
.sbh-tile--active-speaker {
  box-shadow: 0 0 0 3px var(--sbh-speaking-ring), 0 0 24px 6px var(--sbh-speaking-glow);
}
/* Icons in the pill and corner scale with the tile too. */
.sbh-pill svg, .sbh-corner-button svg, .sbh-hand-badge svg {
  width: calc(14px * var(--sbh-scale, 1));
  height: calc(14px * var(--sbh-scale, 1));
}
.sbh-bars { transform: scale(var(--sbh-scale, 1)); transform-origin: left center; }
.sbh-video, .sbh-photo {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--sbh-tile-bg);
  object-fit: contain;
}
/* Your own camera is mirrored like every video app, so moving left looks left. */
.sbh-video--mirrored { transform: scaleX(-1); }
.sbh-initial {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  color: #ffffff;
  font-weight: 900;
  letter-spacing: 0.02em;
}
.sbh-corner {
  position: absolute;
  top: calc(8px * var(--sbh-scale, 1));
  right: calc(8px * var(--sbh-scale, 1));
  display: flex;
  gap: calc(6px * var(--sbh-scale, 1));
}
/* The gear on your own tile only shows while you hover it (or tab to it). */
.sbh-corner-button--on-hover { opacity: 0; transition: opacity 0.12s ease; }
.sbh-tile:hover .sbh-corner-button--on-hover, .sbh-corner-button--on-hover:focus-visible { opacity: 1; }
.sbh-corner-button {
  display: grid;
  place-items: center;
  width: calc(26px * var(--sbh-scale, 1));
  height: calc(26px * var(--sbh-scale, 1));
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: var(--sbh-badge-bg);
  color: var(--sbh-control-text);
  cursor: pointer;
}
.sbh-corner-button:hover, .sbh-corner-button--active { background: var(--sbh-pill-bg); color: var(--sbh-pill-text); }
.sbh-caption {
  --sbh-inset: calc(12px * var(--sbh-scale, 1));
  position: absolute;
  left: var(--sbh-inset);
  right: var(--sbh-inset);
  bottom: var(--sbh-inset);
  display: flex;
  gap: calc(8px * var(--sbh-scale, 1));
}
.sbh-hand-badge {
  display: grid;
  place-items: center;
  flex: none;
  padding: calc(4px * var(--sbh-scale, 1)) calc(8px * var(--sbh-scale, 1));
  border-radius: 999px;
  background: var(--sbh-success);
  color: #ffffff;
}
.sbh-pill {
  display: inline-flex;
  align-items: center;
  gap: calc(8px * var(--sbh-scale, 1));
  max-width: 100%;
  padding: calc(4px * var(--sbh-scale, 1)) calc(12px * var(--sbh-scale, 1));
  overflow: hidden;
  border-radius: 999px;
  background: var(--sbh-pill-bg);
  color: var(--sbh-pill-text);
  font-size: calc(15px * var(--sbh-scale, 1));
  white-space: nowrap;
}
.sbh-pill strong, .sbh-pill-pronouns { overflow: hidden; text-overflow: ellipsis; }
.sbh-pill strong { font-weight: 700; }
.sbh-pill-pronouns { flex-shrink: 1000; }
.sbh-pill-muted { display: grid; color: var(--dt_color-content-imp, #e01e5a); }
.sbh-bars { display: inline-flex; align-items: center; gap: 2px; height: 14px; }
.sbh-bars i {
  width: 3px;
  height: 5px;
  border-radius: 2px;
  background: var(--sbh-speaking-bars);
  animation: sbh-talk 0.9s ease-in-out infinite;
}
.sbh-bars i:nth-child(2) { animation-delay: -0.3s; }
.sbh-bars i:nth-child(3) { animation-delay: -0.6s; }
.sbh-bars i:nth-child(4) { animation-delay: -0.15s; }
@keyframes sbh-talk { 0%, 100% { height: 5px; } 50% { height: 14px; } }
@media (prefers-reduced-motion: reduce) { .sbh-bars i { animation: none; height: 10px; } }
.sbh-footer { overflow-y: auto; padding: 0 8px; }
.sbh-notice { margin: 0 0 8px; font-size: 13px; text-align: center; color: var(--dt_color-content-imp, #ffd6e0); }
.sbh-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; }
.sbh-footer .sbh-controls { padding: 4px 0 12px; }
.sbh-more-closed { display: contents; }
.sbh-more-closed > .sbh-control { display: none; }
.sbh-more { display: flex; order: -1; flex: 0 0 100%; flex-wrap: wrap; justify-content: center; gap: 8px; }
.sbh-control[aria-expanded="true"] { background: var(--sbh-control-hover); }
.sbh-window[data-idle] .sbh-controls:not(:hover):not(:has(:focus-visible, [aria-expanded="true"], dialog[open])) {
  height: 0;
  padding: 0;
  overflow: hidden;
}
.sbh-control {
  position: relative;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--sbh-control-bg);
  color: var(--sbh-control-text);
  cursor: pointer;
  transition: background 0.12s ease;
}
.sbh-control:hover:not(:disabled) { background: var(--sbh-control-hover); }
.sbh-control:disabled { cursor: default; opacity: 0.45; }
.sbh-control--active, .sbh-control--active:hover:not(:disabled) { background: var(--sbh-success); color: #ffffff; }
.sbh-control--warning, .sbh-control--warning:hover:not(:disabled) { background: var(--sbh-control-text); color: var(--sbh-stage-bg); }
.sbh-control--warning:hover:not(:disabled) { filter: brightness(0.9); }
.sbh-control--danger, .sbh-control--danger:hover:not(:disabled) { width: 52px; border-radius: 26px; background: var(--sbh-danger); color: #ffffff; }
.sbh-control--active:hover:not(:disabled), .sbh-control--danger:hover:not(:disabled) { filter: brightness(1.1); }
.sbh-failure {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 12px;
  height: 100%;
  padding: 16px 24px;
  overflow: auto;
  text-align: center;
}
.sbh-failure p { margin: 0; max-width: 48ch; line-height: 1.4; }
.sbh-text-button {
  padding: 6px 16px;
  border: 0;
  border-radius: 6px;
  background: var(--sbh-control-bg);
  color: inherit;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.sbh-text-button:hover { background: var(--sbh-control-hover); }
.sbh-log { display: grid; gap: 6px; width: 100%; min-width: 0; text-align: left; }
.sbh-log-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; opacity: 0.8; }
.sbh-log-bar .sbh-text-button { padding: 4px 10px; font-size: 12px; }
.sbh-log-text {
  max-height: 180px;
  margin: 0;
  padding: 8px;
  overflow: auto;
  border-radius: 6px;
  background: var(--sbh-log-bg);
  font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}
.sbh-window > .sbh-header { grid-area: 1 / 1 / 2 / -1; }
.sbh-window > .sbh-body { grid-area: 2 / 1; }
.sbh-window > .sbh-footer { grid-area: 3 / 1; }
.sbh-window--thread { grid-template-columns: minmax(0, 1fr) var(--sbh-thread-width, 400px); }
.sbh-thread {
  position: relative;
  grid-column: 2;
  grid-row: 2 / 4;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  margin: 0 8px 8px 0;
  overflow: hidden;
  border: 1px solid var(--dt_color-otl-sec, #ffffff1a);
  border-radius: 8px;
  background: var(--dt_color-base-pry, #1a1d21);
  color: var(--dt_color-content-pry, #ffffff);
  line-height: normal;
}
.sbh-thread--overlay {
  z-index: 3;
  grid-column: 1 / -1;
  grid-row: 2;
  margin: 0 8px;
  box-shadow: 0 12px 32px #0006;
}
.sbh-thread > .p-flexpane { flex: 1 1 auto; min-height: 0; }
.sbh-thread-resize {
  position: absolute;
  z-index: 3;
  top: 0;
  bottom: 0;
  left: 0;
  width: 10px;
  cursor: col-resize;
  touch-action: none;
  outline: none;
}
.sbh-thread-resize::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 3px;
  background: var(--dt_color-content-hgl-1, #1d9bd1);
  opacity: 0;
  transition: opacity 0.12s ease 0.1s;
}
.sbh-thread-resize:hover::after, .sbh-thread-resize[data-dragging]::after, .sbh-thread-resize:focus-visible::after { opacity: 1; }
.sbh-thread-close {
  position: absolute;
  z-index: 2;
  top: 12px;
  right: 12px;
  display: inline-flex;
  padding: 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.sbh-thread-close:hover { background: var(--sbh-control-hover); }
.sbh-thread-failed { display: grid; align-content: center; justify-items: center; gap: 12px; height: 100%; padding: 16px; text-align: center; }
.sbh-thread-failed p { margin: 0; }
.sbh-control-badge {
  position: absolute;
  top: -3px;
  right: -3px;
  min-width: 18px;
  height: 18px;
  box-sizing: border-box;
  padding: 0 5px;
  border: 2px solid var(--sbh-stage-bg);
  border-radius: 9px;
  background: var(--sbh-danger);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
}
.sbh-control-badge:empty { min-width: 12px; width: 12px; height: 12px; padding: 0; }
.sbh-resize { position: absolute; z-index: 2; touch-action: none; }
.sbh-resize--n, .sbh-resize--s { left: 14px; right: 14px; height: 6px; cursor: ns-resize; }
.sbh-resize--n { top: 0; }
.sbh-resize--s { bottom: 0; }
.sbh-resize--e, .sbh-resize--w { top: 14px; bottom: 14px; width: 6px; cursor: ew-resize; }
.sbh-resize--e { right: 0; }
.sbh-resize--w { left: 0; }
.sbh-resize--ne, .sbh-resize--nw, .sbh-resize--se, .sbh-resize--sw { width: 16px; height: 16px; }
.sbh-resize--ne { top: 0; right: 0; cursor: nesw-resize; }
.sbh-resize--sw { bottom: 0; left: 0; cursor: nesw-resize; }
.sbh-resize--nw { top: 0; left: 0; cursor: nwse-resize; }
.sbh-resize--se {
  right: 0;
  bottom: 0;
  cursor: nwse-resize;
  background: linear-gradient(135deg, transparent 55%, rgba(255, 255, 255, 0.35) 55%, rgba(255, 255, 255, 0.35) 62%, transparent 62%, transparent 75%, rgba(255, 255, 255, 0.35) 75%, rgba(255, 255, 255, 0.35) 82%, transparent 82%);
}
.sbh-window--bar {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: calc(100vw - 16px);
  padding-right: 12px;
  border-radius: 999px;
}
.sbh-window--bar .sbh-header { flex: 1 1 auto; padding: 8px 4px 8px 20px; }
.sbh-window--bar .sbh-where { font-size: 15px; }
.sbh-window--bar .sbh-header-end { margin: 0; }
.sbh-window--bar .sbh-controls { flex-wrap: nowrap; gap: 8px; }
.sbh-window--bar .sbh-control { width: 40px; height: 40px; }
.sbh-window--bar .sbh-control--danger { width: 52px; }
 .sbh-layout-select {
  max-width: 160px;
  padding: 5px 8px;
  border: 1px solid var(--dt_color-otl-pry, #ffffff29);
  border-radius: 6px;
  background: var(--sbh-stage-bg);
  color: inherit;
  font: inherit;
  font-size: 13px;
}
.sbh-window:not(.sbh-window--filled) .sbh-header { cursor: grab; }
.sbh-cc {
  display: flex;
  flex-direction: column-reverse;
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: min(680px, calc(100% - 48px));
  max-height: min(3lh, calc(100% - 20px));
  padding: 6px 12px;
  box-sizing: content-box;
  border-radius: 10px;
  background: rgb(12 12 16 / 82%);
  color: white;
  text-align: center;
  overflow-y: auto;
  font-size: 15px;
  line-height: 1.4;
}
.sbh-cc > div { flex: none; }
.sbh-cc-line { line-height: inherit; margin: 0; overflow-wrap: anywhere; }
.sbh-cc-line strong { margin-right: 4px; }
/* Settings slide over the stage. */
.sbh-body { position: relative; }
.sbh-settings {
  --sbh-settings-bg: var(--dt_color-base-sec, #222529);
  --sbh-field-bg: var(--dt_color-base-pry, #1a1d21);
  --sbh-field-border: var(--dt_color-otl-pry, #ffffff2e);
  --sbh-error-text: var(--dt_color-content-imp, #ffd6e0);
  position: absolute;
  z-index: 1;
  top: 8px;
  right: 8px;
  bottom: 8px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: min(420px, calc(100% - 16px));
  overflow: hidden;
  border-radius: var(--sbh-tile-radius);
  background: var(--sbh-settings-bg);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08);
}
.sbh-settings[hidden] { display: none; }
.sbh-settings-header { flex: none; padding: 8px 16px 4px; }
.sbh-settings-header .sbh-icon-button { width: 36px; height: 36px; }
.sbh-settings-scroll {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  padding: 12px 16px 16px;
  overflow: auto;
  overscroll-behavior: contain;
}
.sbh-settings-scroll > * { flex: none; }
.sbh-settings h2, .sbh-settings h3 { margin: 0; font-weight: 900; }
.sbh-settings h2 { font-size: 16px; }
.sbh-settings h3 { font-size: 14px; }
.sbh-toolbar-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
.sbh-settings-section { display: flex; flex-direction: column; gap: 8px; }
.sbh-settings-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sbh-select-wrap { position: relative; display: grid; align-items: center; min-width: 0; }
.sbh-select-wrap > svg { position: absolute; inset-inline-end: 10px; pointer-events: none; }
.sbh-select:disabled + svg { opacity: 0.5; }
@media (forced-colors: active) {
  .sbh-select-wrap > svg { display: none; }
  .sbh-select-wrap > .sbh-select { appearance: auto; padding-inline-end: 8px; }
}
.sbh-select {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  appearance: none;
  padding: 6px 8px;
  padding-inline-end: 34px;
  border: 1px solid var(--sbh-field-border);
  border-radius: 6px;
  background: var(--sbh-field-bg);
  color: inherit;
  font: inherit;
  font-size: 14px;
}
.sbh-hint { margin: 0; font-size: 12px; opacity: 0.75; }
.sbh-hint code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
.sbh-text-button:disabled { cursor: default; opacity: 0.45; }
.sbh-text-button--active { background: var(--sbh-success); color: #ffffff; }
.sbh-text-button--active:hover { background: var(--sbh-success); filter: brightness(1.1); }
.sbh-code {
  display: flex;
  height: 260px;
  min-height: 120px;
  overflow: hidden;
  border: 1px solid var(--sbh-field-border);
  border-radius: 6px;
  background: var(--sbh-field-bg);
  font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  resize: vertical;
}
.sbh-code-gutter {
  flex: none;
  margin: 0;
  padding: 8px 6px 8px 8px;
  overflow: hidden;
  font: inherit;
  text-align: right;
  opacity: 0.4;
  user-select: none;
}
.sbh-code-text {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 8px;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  white-space: pre;
  tab-size: 2;
  resize: none;
}
.sbh-code-errors {
  max-height: 120px;
  margin: 0;
  padding: 8px;
  overflow: auto;
  border-radius: 6px;
  background: var(--sbh-log-bg);
  color: var(--sbh-error-text);
  font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
  white-space: pre-wrap;
}
`;
