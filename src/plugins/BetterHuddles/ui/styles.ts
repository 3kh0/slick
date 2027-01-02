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
.sbh-invite-results { max-height: 240px; overflow-y: auto; margin: 0 -8px; }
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
.sbh-invite-feedback:empty { display:none; }
.sbh-invite-feedback { margin: 12px 0; font-size: 13px; }
.sbh-invite-feedback p { margin: 0; }
.sbh-invite-feedback [role="alert"] { color: var(--dt_color-content-imp, #e891a4); }
.sbh-invite-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top:16px; padding-top: 16px; border-top: 1px solid var(--sbh-control-bg); }
.sbh-invite-copy { display: inline-flex; align-items: center; gap: 6px; margin-right: auto; padding: 6px 0; border: 0; background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
.sbh-invite .sbh-invite-send, .sbh-topic .sbh-invite-send { background: var(--dt_color-base-inv-hgl-1, #007a5a); color: #fff; }
.sbh-invite button:disabled, .sbh-topic button:disabled { opacity: .5; cursor: default; }
.sbh-appearance { padding: 10px 16px 16px; }
.sbh-appearance .sbh-sidebar-header { padding: 6px 0 12px; }
.sbh-toolbar-picker {
  position: fixed; inset: auto; margin: 0; padding: 0; box-sizing: border-box;
  width: fit-content; max-width: calc(100vw - 12px); overflow: auto; overscroll-behavior: contain;
  background: var(--sbh-stage-bg); color: var(--sbh-control-text); border: 1px solid var(--sbh-panel-border);
  box-shadow: 0 6px 24px #0004; border-radius: 12px; font: inherit; -webkit-app-region: no-drag;
}
.sbh-toolbar-picker .sbh-quick, .sbh-toolbar-picker.sbh-stickers { padding: 10px; }
.sbh-toolbar-picker.sbh-stickers { width: 360px; }
.sbh-toolbar-picker [role=alert] { margin: 10px; font-size: 14px; }
.sbh-sticker-info { display: flex; justify-content: space-between; align-items: center; gap: 4px; margin: 0 0 8px 6px; font-size: 13px; color: var(--dt_color-content-sec, inherit); }
.sbh-sticker-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sbh-sticker-grid button {
  display: flex; align-items: center; gap: 8px; padding: 10px; min-height: 50px; border-radius: 9px;
  font-size: 14px; font-weight: 600; text-align: left; cursor: pointer; color: inherit; background: var(--sbh-control-bg);
}
.sbh-sticker-grid button span { font-size: 22px; }
.sbh-sticker-grid button:hover { background: var(--sbh-control-hover); }
.sbh-sticker-grid button[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--sbh-success); background: color-mix(in srgb, var(--sbh-success) 14%, transparent); }
.sbh-quick, .sbh-themes { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 8px; }
.sbh-quick { grid-template-columns: repeat(4,1fr); font-size: 24px; }
.sbh-quick button, .sbh-themes button { color: inherit; background: var(--sbh-control-bg); padding: 6px; border-radius: 8px; overflow: hidden; cursor: pointer; border: 2px solid transparent; }
.sbh-themes button { min-height: 75px; font-size: 13px; }
.sbh-themes img { width: 100%; height: 64px; display: block; object-fit: cover; margin-bottom: 4px; border-radius: 4px; }
.sbh-quick button:hover, .sbh-themes button:hover { background: var(--sbh-control-hover); }
.sbh-themes button[aria-pressed=true] { border-color: var(--sbh-success); }
.sbh-backdrop-image, .sbh-bursts { position: absolute; pointer-events: none; inset: 0; width: 100%; height: 100%; }
.sbh-backdrop-image { object-fit: cover; z-index: -3; }
.sbh-backdrop-image:not([data-loaded]) { opacity: 0; }
@keyframes sbh-backdrop-in { from { opacity: 0; } }
.sbh-window[data-strip] > .sbh-backdrop-image { filter: brightness(0.6); }
@media (prefers-reduced-motion: no-preference) {
  .sbh-backdrop-image { transition: filter 200ms ease; }
  .sbh-backdrop-image[data-loaded] { animation: sbh-backdrop-in 400ms ease-out; }
}
.sbh-stage > .sbh-restore-strip:hover { background: var(--sbh-panel-bg); box-shadow: 0 0 0 2px var(--sbh-speaking-ring); }
.sbh-stage > .sbh-restore-strip {
  position: absolute; top: calc(12px + var(--sbh-header-height, 0px)); left: 12px; z-index: 4;
  background: var(--sbh-panel-bg); color: var(--sbh-control-text); opacity: 1;
}
.sbh-backdrop-image[data-dark-top] ~ .sbh-header,
.sbh-backdrop-image[data-dark-bottom] ~ .sbh-footer {
  color: #fff;
  --sbh-control-text: #fff;
  --sbh-control-bg: #ffffff20;
  --sbh-control-hover: #ffffff38;
  --sbh-stage-bg: #17191e;
}
.sbh-backdrop-image[data-dark-top] ~ .sbh-header::before,
.sbh-backdrop-image[data-dark-bottom] ~ .sbh-footer::before {
  content: "";
  position: absolute;
  z-index: -1;
  pointer-events: none;
  background: linear-gradient(var(--sbh-fade-direction), #101218e6, #101218bb calc(100% - 76px), transparent);
}
/* It reaches over the content, where an inherited drag region would swallow clicks. */
.sbh-header::before { inset: 0 0 -68px; --sbh-fade-direction: to bottom; -webkit-app-region: initial; }
.sbh-footer::before { inset: -68px 0 0; --sbh-fade-direction: to top; }
.sbh-backdrop-image[data-loaded]:not([data-dark-top]) ~ .sbh-header > :is(.sbh-where, .sbh-share-switch, .sbh-header-end),
.sbh-backdrop-image[data-loaded]:not([data-dark-bottom]) ~ .sbh-footer .sbh-controls:not(:empty) {
  background: color-mix(in srgb, var(--sbh-stage-bg) 80%, transparent);
  backdrop-filter: blur(14px);
  box-shadow: inset 0 0 0 1px var(--sbh-panel-border), 0 2px 8px #0002;
}
.sbh-header > :is(.sbh-where, .sbh-header-end) { border-radius: 14px; }
.sbh-header > .sbh-where { margin: -3px 0; padding: 3px 5px 3px 12px; }
.sbh-header > .sbh-header-end { margin: -3px 0; padding: 3px 5px; }
.sbh-footer .sbh-controls:not(:empty) { padding: 6px; margin: -6px; border-radius: 28px; }
.sbh-reaction-chips {
  position: absolute; bottom: calc(12px + var(--sbh-reaction-offset, 0px)); right: 14px; z-index: 5;
  display: flex; flex-direction: column; align-items: flex-end; gap: 5px;
  max-width: calc(100% - 28px); max-height: calc(100% - 24px - var(--sbh-reaction-offset, 0px));
  overflow: auto; overscroll-behavior: contain;
}
.sbh-body { container-type:inline-size; }
@container (width < 960px) {
  .sbh-reaction-chips:has(~ .sbh-stage .sbh-cc) { bottom:auto; top:12px; }
}
@container (width >= 960px) {
  .sbh-reaction-chips:has(~ .sbh-stage .sbh-cc) { max-width:38%; }
}
.sbh-reaction-chips button { display:inline-flex; align-items:center; gap:6px; padding:5px 10px; font-size:13px; font-weight:700; color:var(--sbh-control-text); background:var(--sbh-stage-bg); border:1px solid var(--sbh-panel-border); border-radius:18px; cursor:pointer; }
.sbh-reaction-chips button { flex: none; max-width: 100%; }
.sbh-reaction-chips button > img { width:22px; height:22px; border-radius:5px; object-fit:cover; }
.sbh-reaction-chips button > span:last-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sbh-reaction-chips button:hover { border-color:var(--sbh-success); }
.sbh-reaction-chips button[data-reacted] {
  border-color: #3594e5;
  background: color-mix(in srgb, #248cef 23%, var(--sbh-stage-bg));
}
.sbh-reaction-chips button[data-reacted]:hover { background: color-mix(in srgb, #248cef 35%, var(--sbh-stage-bg)); }
.sbh-burst-emoji { width:52px; height:52px; display:grid; place-items:center; overflow:hidden; }
.sbh-burst-emoji .c-emoji, .sbh-burst-emoji img { display:block; width:52px; height:52px; max-width:100%; max-height:100%; object-fit:contain; }
.sbh-burst-emoji .c-emoji img { position:static; margin:0; transform:none; translate:none; }
.sbh-theme .sbh-settings-toggle { margin: 6px 0 14px; }
.sbh-pip-media { isolation: isolate; }
.sbh-bursts { z-index: 5; overflow: hidden; }
.sbh-burst { position: absolute; display: flex; align-items:center; flex-direction: column; gap: 6px; bottom: 28%; transform: translateX(-50%); }
.sbh-burst > img { max-width: 130px; max-height: 108px; border-radius: 12px; }
.sbh-burst > span:last-child { background: #101118cc; color: white; padding: 3px 9px; max-width: 125px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-radius: 16px; font-size: 13px; }
@media (prefers-reduced-motion:no-preference) {
  .sbh-rise { animation: sbh-rise 3s ease-out both; }
}
@keyframes sbh-rise {
  0% { bottom: 9%; opacity: 0; transform: translateX(-50%) rotate(0); }
  16.67% { opacity: 1; }
  32% { transform: translateX(-50%) rotate(5deg); }
  64% { transform: translateX(-50%) rotate(-13deg); }
  83.33% { opacity: 1; }
  100% { bottom: 61%; opacity: 0; transform: translateX(-50%) rotate(0); }
}
.sbh-topic-input {
  display: block; box-sizing: border-box; width: 100%; margin-top: 16px; padding: 10px;
  border: 1px solid var(--dt_color-otl-pry, #888); border-radius: 6px; background: transparent; color: inherit; font: inherit;
}
.sbh-topic-input:focus { outline: 2px solid var(--dt_color-content-hgl-1, #1d9bd1); outline-offset: 1px; }
.sbh-window, .sbh-dock, .sbh-prejoin, .sbh-settings-dialog, .sbh-menu, .sbh-signal-popover {
  --sbh-stage-bg: var(--dt_color-base-pry, #1a1d21);
  --sbh-tile-bg: #000000;
  --sbh-pill-bg: var(--dt_color-base-sec, #f8f8f8);
  --sbh-pill-text: var(--dt_color-content-pry, #1d1c1d);
  --sbh-speaking-ring: var(--dt_color-content-hgl-1, #2bac76);
  --sbh-speaking-glow: var(--dt_color-surf-hgl-1, #2bac7640);
  --sbh-control-bg: var(--dt_color-surf-pry, #ffffff1f);
  --sbh-panel-bg: var(--dt_color-base-sec, #222529);
  --sbh-panel-border: var(--dt_color-otl-sec, #ffffff1a);
  --sbh-control-hover: var(--dt_color-surf-pry-hover, #ffffff33);
  --sbh-control-text: var(--dt_color-content-pry, #ffffff);
  --sbh-success: var(--dt_color-base-inv-hgl-1, #2bac76);
  --sbh-danger: var(--dt_color-base-inv-imp, #e01e5a);
  --sbh-log-bg: var(--dt_color-base-ter, #00000059);
  --sbh-radius: 12px;
  --sbh-live: var(--dt_color-brand-core-slack-green, #2eb67d);
}
.sbh-window {
  position: fixed;
  inset: 0;
  /* Slack's rail is 1000 and earlier in the page; its menus and dialogs are 1000+ and portal in later. */
  z-index: 1000;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  box-sizing: border-box;
  overflow: hidden;
  background: var(--sbh-stage-bg);
  color: var(--sbh-control-text);
  font-family: Slack-Lato, Lato, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 15px;
  line-height: 1.4;
}
/* Over Slack's content area, so the rail and top bar stay in view. */
.sbh-window--docked { inset: auto; border-radius: var(--sbh-radius); }
.sbh-header {
  position: relative;
  container-type: inline-size;
  display: grid;
  --sbh-window-inset: 0px;
  grid-template-columns: minmax(0, 1fr) 0 auto;
  /* Reserve the padded switcher even before the first pin or share. */
  grid-auto-rows: minmax(38px, auto);
  align-items: center;
  justify-items: start;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px 6px calc(12px + var(--sbh-window-inset));
  cursor: default;
  user-select: none;
  touch-action: none;
}
/* On the children, so the header's fade can sit behind the body. Their menus open over the sidebar. */
.sbh-header > *, .sbh-footer > .sbh-controls { z-index: 4; }
.sbh-header:has(> .sbh-share-switch) { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
.sbh-host[data-mac-desktop="true"] .sbh-window:not(:fullscreen, .sbh-window--docked) .sbh-header {
  --sbh-window-inset: 88px;
  -webkit-app-region: drag;
}
.sbh-header button { -webkit-app-region: no-drag; }
.sbh-control-tip {
  position: fixed; inset: auto; margin: 0; padding: 6px 10px; width: max-content; max-width: min(300px, calc(100vw - 32px)); overflow-wrap:anywhere;
  border: 0; border-radius: 7px; pointer-events: none; box-shadow: 0 2px 8px #0003;
  font: 700 13px/18px Slack-Lato, Lato, system-ui, sans-serif; background: #1d1c1d; color: white;
}
.sbh-header-button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  opacity: 0.8;
  cursor: pointer;
}
.sbh-header-button:hover, .sbh-header-button[aria-pressed="true"] { background: var(--sbh-control-bg); opacity: 1; }
.sbh-audio-devices { display: flex; flex-wrap: wrap; gap: 12px; }
.sbh-audio-device { display: grid; gap: 4px; min-width: 0; flex: 1 1 160px; }
.sbh-audio-device select { width: 100%; min-width: 0; }
.sbh-where {
  position: relative;
  z-index: 1;
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  max-width: 100%;
}
.sbh-where-name,.sbh-card-main button{padding:0;text-align:left;cursor:pointer;color:inherit;background:none;font:inherit;border:0;-webkit-app-region:no-drag}
.sbh-where-name:hover,.sbh-subtitle:hover{text-decoration:underline}
.sbh-where .sbh-topic-name { font-size:15px; font-weight:500; min-width:0; border-left:1px solid var(--sbh-panel-border); padding-left:10px; }
.sbh-notes-open { margin-left:auto; }
.sbh-card-main .sbh-subtitle{font-size:13px;opacity:.76;font-variant-numeric:tabular-nums}
.sbh-action-row{display:flex;align-items:stretch;flex:none}
.sbh-action-row .sbh-menu-item{min-width:0;flex:1}
.sbh-action-row .sbh-icon-button{border-left:1px solid var(--sbh-panel-border);width:36px}
.sbh-card-controls .sbh-menu{max-width:calc(100% + 2px);min-width:min(220px,100%)}
.sbh-segments{display:flex;flex-wrap:wrap;padding:3px;background:var(--sbh-panel-bg);border:1px solid var(--sbh-panel-border);border-radius:8px;gap:3px}
.sbh-segments button{cursor:pointer;padding:6px 10px;flex:1;border:none;border-radius:6px;background:none;color:inherit;font:inherit;font-size:13px;white-space:nowrap}
.sbh-segments button[aria-pressed=true],.sbh-segments button:hover{background:var(--sbh-control-hover)}
.sbh-pin-demo{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center;padding:18px 10px;background:var(--sbh-panel-bg);border-radius:10px}
.sbh-pin-demo span{display:grid;place-items:center;background:var(--sbh-control-bg);padding:9px;border-radius:24px}
.sbh-pin-demo span:last-child{background:var(--sbh-danger);color:white}
.sbh-pin-demo[data-card=true] span{border-radius:9px;width:35px}
.sbh-pins{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(155px,1fr))}
.sbh-pins label{display:flex;gap:7px;align-items:center;cursor:pointer}
.sbh-pins input{accent-color:var(--sbh-success)}
.sbh-where-name { overflow: hidden; font-size: 16px; font-weight: 900; text-overflow: ellipsis; white-space: nowrap; }
.sbh-header-end {
  grid-area: 1 / 3;
  display: inline-flex;
  align-items: center;
  justify-self: end;
  gap: 2px;
}
.sbh-meta {
  flex: none;
  font-size: 13px;
  opacity: 0.7;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sbh-signal-wrap {
  margin-left: -5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  flex-shrink: 0;
  cursor: default;
  -webkit-app-region: no-drag;
}
.sbh-signal-wrap:hover { background: var(--sbh-control-bg); }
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
@media (prefers-reduced-motion: reduce) { .sbh-signal--reconnecting i:nth-child(1) { animation: none; } }
.sbh-signal-popover {
  position: absolute;
  top: calc(100% + 8px);
  left: max(0px, 100% - 248px);
  z-index: 30;
  box-sizing: border-box;
  width: min(248px, 100cqi);
  padding: 12px;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 12px;
  background: var(--sbh-panel-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 12px 32px #0006;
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
  position: relative;
  isolation: isolate;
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
.sbh-leaving { position: absolute; inset: 0; z-index: -1; pointer-events: none; }
.sbh-stage-main { flex: 1; min-width: 0; min-height: 0; position: relative; }
.sbh-main-grid { position: absolute; inset: 0; }
.sbh-grid-cell { position: absolute; top: var(--sbh-row-top); }
.sbh-grid-cell, .sbh-stage:not(.sbh-stage--stacked) .sbh-strip-tiles > .sbh-tile:first-child {
  --sbh-clearance: calc(var(--sbh-header-height, 0px) - var(--sbh-row-top, 0px) - 10px);
}
.sbh-photo-group { width:100%;height:100%;display:flex;flex-wrap:wrap;justify-content:center;align-content:center }
.sbh-strip-pane { position: relative; flex: none; min-width: 0; min-height: 0; }
.sbh-strip-resize {
  position: absolute; top: 0; bottom: 0; right: 100%; width: 12px; z-index: 3;
  cursor: col-resize; touch-action: none; outline: none;
}
.sbh-stage--left .sbh-strip-resize { left: 100%; right: auto; }
.sbh-stage--stacked .sbh-strip-resize { inset: auto 0 100%; width: auto; height: 12px; cursor: row-resize; }
.sbh-strip-resize::after {
  content: ''; position: absolute; inset: 0 4px; border-radius: 3px;
  background: var(--sbh-speaking-ring); opacity: 0; transition: opacity 120ms ease;
}
.sbh-stage--stacked .sbh-strip-resize::after { inset: 4px 0; }
.sbh-strip-resize:is(:hover, :active, :focus-visible)::after { opacity: 1; }
.sbh-participant-strip { height: 100%; overflow: hidden auto; scrollbar-width: thin; }
/* Lets a tile slide in from the stage, where there's nothing to scroll. */
.sbh-participant-strip[data-arriving]:not([data-before], [data-after]) { overflow: visible; }
.sbh-strip-tiles { display: flex; flex-direction: column; gap: 12px; }
.sbh-stage--stacked .sbh-participant-strip { overflow: auto hidden; --sbh-strip-direction: to right; }
.sbh-stage--stacked .sbh-strip-tiles { flex-direction: row; width: max-content; }
.sbh-participant-strip[data-before] { --sbh-strip-start: min(32px, 15%); }
.sbh-participant-strip[data-after] { --sbh-strip-end: min(32px, 15%); }
.sbh-participant-strip:is([data-before], [data-after]) {
  mask-image: linear-gradient(var(--sbh-strip-direction, to bottom), transparent, black var(--sbh-strip-start, 0px),
    black calc(100% - var(--sbh-strip-end, 0px)), transparent);
}
.sbh-ink { position: absolute; inset: 0; margin: auto; cursor: crosshair; z-index: 2; touch-action: none; }
.sbh-share-pen { position: absolute; top: var(--sbh-action-top); right: calc(14px + var(--sbh-action-size)); display: grid; place-items: center; width: var(--sbh-action-size); height: var(--sbh-action-size); border-radius: 8px; border: none; background: #0009; color: white; z-index: 3; cursor: pointer; }
.sbh-share-pen[aria-pressed="true"] { background: #1976ac; }
.sbh-share-expand span { z-index: 3; }
.sbh-share-expand { position: absolute; inset: 0; border: 0; padding: 0; background: transparent; color: white; cursor: zoom-in; }
.sbh-share-expand[aria-pressed="true"] { cursor: zoom-out; }
.sbh-share-expand span { position: absolute; top: var(--sbh-action-top); right: 8px; display: grid; place-items: center; width: var(--sbh-action-size); height: var(--sbh-action-size); border-radius: 8px; background: #0009; transform-origin: calc(100% + 8px) var(--sbh-action-origin); }
.sbh-share-expand:focus-visible { outline: 2px solid white; outline-offset: -3px; }
.sbh-still-connecting { position: absolute; top: 12px; left: 0; right: 0; z-index: 4; margin: 0; text-align: center; pointer-events: none; }
.sbh-still-connecting span {
  display: inline-block; padding: 6px 14px; border-radius: 999px; background: var(--sbh-pill-bg); color: var(--sbh-pill-text);
  font-size: 14px; font-weight: 700;
}
/* A soft light passes over people the call hasn't reached yet. */
.sbh-shimmer { position: absolute; inset: 0; overflow: hidden; opacity: 0; transition: opacity 250ms ease-out; pointer-events: none; }
.sbh-tile--waiting > .sbh-shimmer { opacity: 1; }
.sbh-shimmer::before {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(105deg, transparent 30%, #ffffff2e 50%, transparent 70%);
  animation: sbh-shimmer 1.1s ease-in-out infinite;
}
@keyframes sbh-shimmer { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
.sbh-photo-layer { transition: opacity 250ms ease-out; }
.sbh-tile--waiting > .sbh-photo-layer { opacity: 0.6; }
@media (prefers-reduced-motion: reduce) {
  .sbh-shimmer { display: none; }
  .sbh-photo-layer { transition: none; }
}
.sbh-tile {
  --sbh-action-size: max(22px, calc(30px * var(--sbh-scale, 1)));
  --sbh-action-top: clamp(calc(8px * var(--sbh-scale, 1)), var(--sbh-clearance, 0px), calc(100% - var(--sbh-action-size) - 3px));
  /* How far above the buttons the tile's top edge is, so they can scale from its corners. */
  --sbh-action-origin: calc(-1 * max(8px * var(--sbh-scale, 1), var(--sbh-clearance, 0px)));
  position: relative;
  flex: none;
  margin: 0;
  overflow: hidden;
  border-radius: calc(12px * var(--sbh-scale, 1));
  background: var(--sbh-tile-bg);
}
/* Drawn inside the tile's edge: a ring outside it is clipped where the tile meets the stage's edge. */
.sbh-tile::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 3;
  border-radius: inherit;
  box-shadow: inset 0 0 0 0 transparent;
  transition: box-shadow 320ms ease-out;
  pointer-events: none;
}
.sbh-layout-sample {
  display: flex; gap: 8px; padding: 14px; box-sizing: border-box; height: 148px; align-items: center;
  justify-content: center; overflow: hidden; background: var(--sbh-panel-bg); border-radius: 10px;
}
.sbh-layout-sample :is(span, strong), .sbh-sample-photos[data-grouped] {
  display: grid; place-items: center; flex: 1; max-width: 120px; max-height: 100%; aspect-ratio: 1;
  min-width: 0; border-radius: 7px; color: white; background: #366064; font-size: 13px;
}
.sbh-layout-sample > strong { background: #515274; aspect-ratio: 16/9; max-width: 213px; }
.sbh-layout-sample > span:nth-child(2) { background: #624f7a; }
.sbh-layout-sample > span:last-child { background: #725547; }
.sbh-sample-photos { display: contents; }
.sbh-sample-photos[data-grouped] { grid-template-columns: repeat(2, 1fr); gap: 4px; background: none; }
.sbh-sample-photos[data-grouped] span { width: 100%; font-size: 11px; }
.sbh-sample-photos span:nth-child(1) { background: #545f7b; }
.sbh-sample-photos span:nth-child(2) { background: #834959; }
.sbh-sample-photos span:nth-child(3) { background: #456747; }
.sbh-sample-photos span:nth-child(4) { background: #725547; }
.sbh-layout-sample .sbh-sample-strip{align-self:stretch;display:grid;width:68px;flex-shrink:0;gap:4px}
.sbh-layout-sample[data-bottom] { flex-direction: column; }
.sbh-layout-sample[data-bottom] > strong { min-height: 0; }
.sbh-layout-sample[data-bottom] .sbh-sample-strip { align-self:center; height: 30px; grid-template-columns:repeat(3,30px); }
.sbh-layout-sample .sbh-sample-strip i{border-radius:4px;background:#366064}
.sbh-layout-sample .sbh-sample-strip i:nth-child(2){background:#624f7a}
.sbh-layout-sample .sbh-sample-strip i:last-child{background:#725547}
.sbh-share-switch {
  position: relative;
  grid-area: 1 / 2;
  margin-right: var(--sbh-window-inset);
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: var(--sbh-control-bg);
  border-radius: 11px;
  -webkit-app-region: no-drag;
}
.sbh-share-switch button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.sbh-share-switch button:is([aria-pressed=true], [data-selected], [aria-checked=true]) {
  background: var(--sbh-speaking-glow); box-shadow: inset 0 0 0 1.5px var(--sbh-speaking-ring);
}
.sbh-focus-list {
  display: flex; align-items: center; gap: 2px;
  box-sizing: content-box;
  --sbh-focus-space: calc(100cqi - 550px);
  max-width: clamp(40px, round(down, var(--sbh-focus-space), 40px), 200px);
  border-left: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  padding-left: 5px; margin-left: 3px; -webkit-app-region: no-drag;
}
.sbh-focus-button { flex: none; width: 38px; opacity: 1; }
.sbh-focus-avatar { display: inline-flex; position: relative; padding-right: 5px; }
.sbh-focus-badge {
  position: absolute; display: grid; place-items: center; right: -3px; bottom: -4px;
  width: 14px; height: 14px; border-radius: 5px; color: white; background: #23252a;
  box-shadow: 0 0 0 1px #ffffff2e;
}
.sbh-focus-badge svg { stroke-width: 2.4; }
.sbh-focus-more {
  display: flex; justify-content: center; align-items: center; width: 38px;
  font: inherit; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums;
}
.sbh-focus-more[aria-expanded=true] { background: var(--sbh-control-hover); opacity: 1; }
.sbh-share-switch .sbh-focus-menu {
  top: calc(100% + 8px); bottom: auto; width: min(248px, 100cqi);
}
.sbh-focus-menu .sbh-menu-item { padding: 8px; }
.sbh-focus-menu .sbh-menu-detail { margin-left: auto; }
@container (width < 760px) { .sbh-where .sbh-topic-name { display:none; } }
@container (width < 470px) { .sbh-where .sbh-meta[data-time] { display:none; } }
@container (width < 600px) {
  .sbh-where { grid-column: 1 / -1; }
  .sbh-share-switch { grid-area: 2 / 1 / 3 / -1; margin-right: 0; }
  .sbh-header-end { grid-area: 2 / 1 / 3 / -1; }
  .sbh-focus-list { --sbh-focus-space: calc(100cqi - 204px); }
  .sbh-share-switch .sbh-focus-menu { left: 0; transform: none; }
}
.sbh-tile:is(.sbh-tile--speaking, .sbh-tile--active-speaker)::after { transition-duration: 120ms; }
@media (prefers-reduced-motion: reduce) {
  .sbh-tile::after, .sbh-tile:is(.sbh-tile--speaking, .sbh-tile--active-speaker)::after { transition: none; }
}
.sbh-tile--speaking::after {
 --sbh-ring-size:4px;
  box-shadow: inset 0 0 0 3px var(--sbh-speaking-ring), inset 0 0 18px 2px var(--sbh-speaking-glow);
}
.sbh-tile--active-speaker::after {
  box-shadow:
    inset 0 0 0 var(--sbh-ring-size,0px) var(--sbh-speaking-ring),
    inset 0 0 18px 4px var(--sbh-speaking-glow),
    inset 0 0 56px 16px var(--sbh-speaking-glow);
}
/* Icons in the pill and corner scale with the tile too. */
.sbh-pill svg {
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
/* Square tiles, and cameras a hair off their tile's shape. */
.sbh-tile[data-fill] .sbh-video { object-fit: cover; }
/* The photo waits under the camera, and its last frame lies on top, so neither leaves a black gap. */
.sbh-tile > :is(.sbh-video, .sbh-photo-layer, .sbh-frozen) { position: absolute; inset: 0; }
.sbh-video[data-pending] { opacity: 0; }
/* Its last picture, while your connection can't carry the video. The waits keep short pauses from flashing. */
.sbh-video[data-stale], .sbh-video[data-stale] ~ .sbh-frozen > .sbh-video {
  filter: blur(calc(12px * var(--sbh-scale, 0.6))) brightness(0.65); scale: 1.08;
}
.sbh-video[data-share][data-stale], .sbh-video[data-share][data-stale] ~ .sbh-frozen > .sbh-video { filter: brightness(0.45); scale: none; }
.sbh-card-face-video .sbh-video[data-stale] { filter: blur(2px) brightness(0.65); }
video.sbh-video { transition: filter 0.3s ease, scale 0.3s ease; }
video.sbh-video[data-stale] { transition-delay: 0.5s; }
.sbh-stale-note {
  position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none;
  animation: sbh-stale-note 0.2s ease-out 1s backwards;
}
.sbh-stale-note span {
  padding: calc(6px * var(--sbh-scale, 0.8)) calc(14px * var(--sbh-scale, 0.8)); border-radius: 999px;
  background: #000a; color: white; font-size: calc(15px * var(--sbh-scale, 0.8)); font-weight: 700; white-space: nowrap;
}
.sbh-mini:not(.sbh-mini--1) .sbh-stale-note { display: none; }
@keyframes sbh-stale-note { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { video.sbh-video { transition: none; } }
.sbh-frozen { pointer-events: none; }
/* Your own camera is mirrored like every video app, so moving left looks left. */
.sbh-video--mirrored { transform: scaleX(-1); }
.sbh-tile[data-zoomed] > :is(.sbh-video, .sbh-ink) { transform: var(--sbh-zoom); }
.sbh-tile[data-zoomed] > .sbh-video--mirrored { transform: var(--sbh-zoom) scaleX(-1); }
.sbh-tile[data-zoomed] > .sbh-share-expand { cursor: grab; }
.sbh-tile[data-zoomed] > .sbh-share-expand:active { cursor: grabbing; }
.sbh-zoom-level {
  position: absolute; right: 8px; bottom: 8px; z-index: 3; padding: 4px 10px; border: 0; border-radius: 8px;
  background: #000000b3; color: white; font: inherit; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; cursor: pointer;
}
.sbh-zoom-level:hover { background: white; color: #17181c; }
.sbh-zoom-level:focus-visible { outline: 2px solid white; outline-offset: 1px; }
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
  top: var(--sbh-action-top);
  right: calc(8px * var(--sbh-scale, 1));
  transform-origin: calc(100% + 8px * var(--sbh-scale, 1)) var(--sbh-action-origin);
  display: flex;
  gap: 4px;
  z-index: 1;
}
.sbh-camera-expand span { right: auto; left: calc(8px * var(--sbh-scale, 1)); transform-origin: calc(-8px * var(--sbh-scale, 1)) var(--sbh-action-origin); }
.sbh-corner-button, .sbh-camera-expand span {
  width: var(--sbh-action-size);
  height: var(--sbh-action-size);
  border-radius: 8px; background: #17181cda; color: white;
}
@media (hover: hover) {
  .sbh-tile:not(:hover, :focus-within) .sbh-corner-button:not([aria-pressed="true"]),
  .sbh-tile:not(:hover, :focus-within) .sbh-camera-expand span { opacity: 0; pointer-events: none; }
}
.sbh-corner-button {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  cursor: pointer;
}
.sbh-corner-button[aria-pressed="true"] { background: var(--sbh-success); color: white; }
.sbh-corner-button:hover:not(:disabled) { background: white; color: #17181c; }
.sbh-corner-button:disabled { cursor: default; opacity: .7; }
.sbh-corner-button:focus-visible { outline: 2px solid white; outline-offset: 1px; }
.sbh-caption {
  --sbh-inset: calc(12px * var(--sbh-scale, 1));
  position: absolute;
  left: var(--sbh-inset);
  right: var(--sbh-inset);
  bottom: var(--sbh-inset);
  transform-origin: calc(-1 * var(--sbh-inset)) calc(100% + var(--sbh-inset));
  display: flex;
  gap: calc(8px * var(--sbh-scale, 1));
}
.sbh-hand-badge {
  display: grid;
  place-items: center;
  flex: none;
  padding: calc(4px * var(--sbh-scale, 1)) calc(8px * var(--sbh-scale, 1));
  border-radius: 999px;
  background: #101118cc;
  font-size: calc(18px * var(--sbh-scale, 1));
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
.sbh-pill-label {
  display: flex; flex-wrap: wrap; min-width: 0; line-height: 1.3; max-height: 1.3em; overflow: clip;
  column-gap: calc(8px * var(--sbh-scale, 1));
}
.sbh-pill strong { font-weight: 700; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.sbh-pill-pronouns { flex: none; }
.sbh-pill-away { flex: none; opacity: 0.7; }
.sbh-tile--away > .sbh-photo-layer { opacity: 0.4; }
.sbh-pill-muted { display: grid; color: var(--dt_color-content-imp, #e01e5a); }
.sbh-bars { display: inline-flex; align-items: center; gap: 2px; height: 14px; }
.sbh-bars i {
  width: 3px;
  height: 5px;
  border-radius: 2px;
  background: var(--sbh-speaking-ring);
  animation: sbh-talk 0.9s ease-in-out infinite;
}
.sbh-bars i:nth-child(2) { animation-delay: -0.3s; }
.sbh-bars i:nth-child(3) { animation-delay: -0.6s; }
.sbh-bars i:nth-child(4) { animation-delay: -0.15s; }
@keyframes sbh-talk { 0%, 100% { height: 5px; } 50% { height: 14px; } }
@media (prefers-reduced-motion: reduce) { .sbh-bars i { animation: none; height: 10px; } }
.sbh-footer {
  position: relative;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 8px 18px 18px;
}
.sbh-footer-start, .sbh-footer-end { flex: 1 1 0; display: flex; min-width: max-content; }
.sbh-footer-start { position: relative; align-self: stretch; container: speaker-slot / size; min-width: 0; }
.sbh-footer-end { justify-content: flex-end; }
.sbh-toasts {
  position: relative; z-index: 4; grid-area: 2 / 1; place-self: start;
  width: min(380px, 100% - 24px); margin: 12px; padding: 0; list-style: none;
}
.sbh-toast {
  position: absolute; inset: 0 0 auto; box-sizing: border-box; overflow: hidden; margin: 0;
  border-radius: 12px; background: var(--sbh-stage-bg); color: var(--sbh-control-text);
  box-shadow: 0 6px 20px rgb(0 0 0 / 30%), 0 0 0 1px var(--sbh-panel-border);
  font-size: 14px; line-height: 1.35; transform-origin: bottom; user-select: none; touch-action: pan-y;
}
.sbh-toast-body { display: flex; align-items: center; gap: 10px; min-height: 44px; box-sizing: border-box; padding: 7px 8px 7px 12px; }
.sbh-toast-icon { display: flex; flex: none; }
.sbh-toast[data-kind="success"] .sbh-toast-icon { color: var(--sbh-success); }
.sbh-toast[data-kind="warning"] .sbh-toast-icon { color: var(--dt_color-content-hgl-3, #ecb22e); }
.sbh-toast[data-kind="error"] .sbh-toast-icon { color: var(--sbh-danger); }
.sbh-toast-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sbh-toast-action {
  flex: none; padding: 5px 10px; border: 0; border-radius: 8px; background: var(--sbh-control-bg); color: inherit;
  font: inherit; font-size: 13px; font-weight: 700; white-space: nowrap; cursor: pointer;
}
.sbh-toast-close { display: grid; flex: none; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: inherit; opacity: .7; cursor: pointer; }
.sbh-toast-action:hover, .sbh-toast-close:hover { background: var(--sbh-control-hover); opacity: 1; }
.sbh-toast[data-behind] .sbh-toast-body { opacity: 0; pointer-events: none; }
.sbh-toast--leaving { opacity: 0; pointer-events: none; }
@media (prefers-reduced-motion: no-preference) {
  .sbh-toast { animation: sbh-toast-in 260ms cubic-bezier(.22, 1, .36, 1); transition: transform 260ms cubic-bezier(.22, 1, .36, 1), height 260ms cubic-bezier(.22, 1, .36, 1), translate 200ms ease, opacity 200ms ease; }
  .sbh-toast-body { transition: opacity 160ms ease; }
  .sbh-toast[data-swiping] { transition: none; }
  .sbh-toast--leaving { animation: sbh-toast-out 180ms ease-in forwards; }
}
@keyframes sbh-toast-in { from { opacity: 0; translate: 0 -12px; } }
@keyframes sbh-toast-out { from { opacity: 1; } to { opacity: 0; translate: var(--sbh-toast-swipe, 0px) -8px; } }
.sbh-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; }
.sbh-window[data-idle] > :is(.sbh-header, .sbh-footer):not([data-picker]):not(:hover):not(:has(:focus-visible, [aria-expanded="true"])):not(.sbh-toasts:not(:empty) ~ *) {
  --sbh-bar-visibility: hidden;
  --sbh-bar-opacity: 0;
}
.sbh-header, .sbh-footer::before, .sbh-footer > :is(.sbh-controls, .sbh-footer-end) {
  visibility: var(--sbh-bar-visibility, visible);
}
.sbh-header::before, .sbh-header > *, .sbh-footer::before, .sbh-footer > :is(.sbh-controls, .sbh-footer-end) {
  opacity: var(--sbh-bar-opacity, 1);
}
@media (prefers-reduced-motion:no-preference) {
  .sbh-window--auto .sbh-header { transition: visibility 140ms; }
  .sbh-window--auto .sbh-header::before, .sbh-window--auto .sbh-header > * { transition: opacity 140ms ease; }
  .sbh-window--auto .sbh-footer::before,
  .sbh-window--auto .sbh-footer > :is(.sbh-controls, .sbh-footer-end) { transition: opacity 140ms ease, visibility 140ms; }
}
.sbh-control {
  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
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
.sbh-control[aria-expanded="true"] { background: var(--sbh-control-hover); }
.sbh-control--active, .sbh-control--active:hover:not(:disabled) { background: var(--sbh-control-text); color: var(--sbh-stage-bg); }
.sbh-control--off, .sbh-control--off:hover:not(:disabled) {
  background: color-mix(in srgb, var(--sbh-danger) 28%, var(--sbh-stage-bg));
  color: color-mix(in srgb, var(--sbh-danger) 55%, var(--sbh-control-text));
}
.sbh-control--danger, .sbh-control--danger:hover:not(:disabled) { width: 64px; border-radius: 22px; background: var(--sbh-danger); color: #ffffff; }
.sbh-control--active:hover:not(:disabled), .sbh-control--off:hover:not(:disabled), .sbh-control--danger:hover:not(:disabled) { filter: brightness(1.12); }
.sbh-split { position: relative; display: inline-flex; align-items: center; border-radius: 22px; background: var(--sbh-control-bg); }
.sbh-split--active:has(.sbh-share-control) { background: #165b47; color: white; }
.sbh-share-control.sbh-control--active, .sbh-share-control.sbh-control--active:hover:not(:disabled) { background:#218960; color:white; }
.sbh-share-badge { position:absolute; right:-3px; bottom:-2px; display:grid; place-items:center; width:20px;height:20px;
  background:#ccffeb; color:#08573e; border-radius:50%; box-shadow:0 0 0 2px var(--sbh-stage-bg); pointer-events:none; }
.sbh-share-badge svg {stroke-width:2.4}
.sbh-card-action .sbh-share-badge, .sbh-footer[data-small] .sbh-share-badge {width:16px;height:16px;right:-2px;bottom:-1px;}
.sbh-card-action .sbh-share-badge svg, .sbh-footer[data-small] .sbh-share-badge svg {width:12px;height:12px}
.sbh-split--off { background: color-mix(in srgb, var(--sbh-danger) 16%, var(--sbh-stage-bg)); }
.sbh-split-toggle {
  display: grid;
  place-items: center;
  width: 30px;
  height: 44px;
  padding: 0 0 0 4px;
  border: 0;
  border-radius: 22px 0 0 22px;
  background: transparent;
  color: inherit;
  opacity: 0.8;
  cursor: pointer;
}
.sbh-split-toggle:hover:not(:disabled), .sbh-split-toggle[aria-expanded="true"] { opacity: 1; }
.sbh-split-toggle:disabled { cursor: default; opacity: 0.45; }
@media (width < 640px) and (height < 560px) {
  .sbh-window > .sbh-header { padding-block: 4px; gap: 4px; grid-auto-rows: minmax(32px, auto); }
  .sbh-where:has(+ .sbh-header-end) { grid-column: 1; gap: 6px; }
  .sbh-where + .sbh-header-end { grid-area: 1 / 3; }
}
.sbh-footer[data-narrow] { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; padding: 6px 12px; }
.sbh-footer[data-narrow] > .sbh-controls { grid-area: 1 / 1 / 2 / -1; justify-self: center; }
.sbh-footer > .sbh-controls { flex-wrap: nowrap; }
.sbh-footer[data-small] .sbh-controls { gap: 4px; }
.sbh-footer[data-small] .sbh-control { width: 32px; height: 32px; }
.sbh-footer[data-small] .sbh-control--danger { width: 40px; }
.sbh-footer[data-small] .sbh-split-toggle { width: 22px; height: 32px; }
.sbh-footer[data-narrow] > .sbh-controls { position: relative; }
.sbh-footer[data-narrow] > .sbh-controls > :is(.sbh-menu-anchor,.sbh-split) { position:static; }
.sbh-footer[data-narrow] .sbh-menu { left: 50%; transform: translateX(-50%); }
.sbh-menu-anchor { position: relative; display: inline-flex; }
.sbh-menu {
  position: absolute;
  z-index: 5;
  bottom: calc(100% + 10px);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-width: 220px;
  max-width: min(320px, calc(100vw - 32px));
  max-height: min(420px, calc(100vh - 140px));
  padding: 6px;
  overflow-y: auto;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 12px;
  background: var(--sbh-panel-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 12px 32px #0006;
}
.sbh-menu--start { left: 0; }
.sbh-menu--center { left: 50%; transform: translateX(-50%); }
.sbh-menu--end { right: 0; }
.sbh-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 10px 7px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.sbh-menu-item:hover:not(:disabled), .sbh-menu-item:focus-visible { background: var(--sbh-control-bg); outline: none; }
.sbh-menu-item:disabled { cursor: default; opacity: 0.45; }
.sbh-menu-icon { display: grid; place-items: center; flex: none; width: 18px; height: 18px; }
.sbh-menu-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-menu-heading { padding: 8px 10px 4px 34px; font-size: 12px; font-weight: 700; opacity: 0.65; }
.sbh-menu-separator { height: 1px; margin: 6px 4px; background: var(--sbh-panel-border); }
.sbh-menu--share {width:248px}
.sbh-share-source {padding:4px 6px}
.sbh-share-source .sbh-hint {margin:6px 4px 0;font-size:12px;line-height:1.35;white-space:normal;opacity:.75}
.sbh-menu--share .sbh-menu-item {min-height:38px}
.sbh-menu--share .sbh-menu-switch {padding-left:6px}
.sbh-menu-switch .sbh-menu-label {flex:1}
.sbh-menu--audio { width: 290px; padding: 8px; }
.sbh-menu-section { display: flex; flex-direction: column; }
.sbh-menu-section + .sbh-menu-section { margin-top: 10px; }
.sbh-menu-section-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
  padding: 2px 6px 6px;
  font-size: 12px;
  font-weight: 700;
  opacity: 0.75;
}
.sbh-level { display: flex; align-items: center; gap: 3px; }
.sbh-level i { width: 4px; height: 10px; border-radius: 2px; background: var(--sbh-control-bg); }
.sbh-level i.sbh-level-on { background: var(--sbh-speaking-ring); }
.sbh-menu-mini-button {
  padding: 3px 10px;
  border: 0;
  border-radius: 6px;
  background: var(--sbh-control-bg);
  color: inherit;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.sbh-menu-mini-button:hover:not(:disabled), .sbh-menu-mini-button:focus-visible { background: var(--sbh-control-hover); outline: none; }
.sbh-menu-mini-button:disabled { cursor: default; opacity: 0.6; }
.sbh-picker { position: relative; display: flex; flex-direction: column; }
.sbh-dropdown {
  position: fixed;
  z-index: 1200;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 5px;
  overflow-y: auto;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 11px;
  background: var(--sbh-panel-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 12px 32px #000a;
}
.sbh-dropdown .sbh-menu-item { padding: 7px 8px 7px 4px; }
.sbh-dropdown-action { margin-top: 4px; }
.sbh-picker-button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 8px;
  background: var(--sbh-log-bg);
  color: inherit;
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.sbh-picker-button .sbh-menu-label { flex: 1; }
.sbh-picker-button:hover:not(:disabled), .sbh-picker-button:focus-visible, .sbh-picker-button[aria-expanded="true"] {
  border-color: var(--sbh-control-hover);
  outline: none;
}
.sbh-picker-button:disabled { cursor: default; opacity: 0.45; }
.sbh-menu-switch { justify-content: space-between; padding-left: 10px; }
.sbh-menu-detail { margin-left: 4px; font-size: 12px; opacity: 0.65; }
.sbh-switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 18px;
  border-radius: 9px;
  background: var(--sbh-control-hover);
}
.sbh-switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #ffffff;
}
.sbh-menu-switch[aria-checked="true"] .sbh-switch { background: var(--sbh-success); }
.sbh-menu-switch[aria-checked="true"] .sbh-switch::after { left: 14px; }
.sbh-menu--audio .sbh-menu-section:last-child .sbh-menu-item[role="menuitem"] { padding-left: 10px; }
.sbh-menu--camera { width: 300px; max-height: min(600px, calc(100vh - 140px)); }
.sbh-camera-preview {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  aspect-ratio: 16 / 10;
  margin-bottom: 10px;
  overflow: hidden;
  border-radius: 10px;
  background: var(--sbh-log-bg);
}
.sbh-camera-preview-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sbh-camera-preview-error { position: relative; margin: 0; padding: 0 16px; font-size: 12px; text-align: center; opacity: 0.8; }
.sbh-menu-section-note { padding-left: 6px; font-weight: 400; text-align: right; }
.sbh-menu--camera .sbh-menu-section-note { font-size: 11px; }
.sbh-bg-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.sbh-settings-body .sbh-bg-tiles { grid-template-columns: repeat(auto-fill, minmax(min(114px, 100%), 1fr)); gap: 10px; }
.sbh-bg-tiles[aria-disabled="true"] { opacity: 0.4; }
.sbh-bg-image { position: relative; display: grid; }
.sbh-bg-tile {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 9;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 9px;
  background: var(--sbh-log-bg);
  color: inherit;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.sbh-bg-tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sbh-bg-tile--blur { background: radial-gradient(circle at 30% 30%, #7d8b9a, #3a4049); color: #ffffff; }
.sbh-bg-tile--add { display: flex; justify-content: center; gap: 5px; border-style: dashed; }
.sbh-bg-tile:disabled { cursor: default; }
.sbh-bg-tile:hover:not(:disabled), .sbh-bg-tile:focus-visible { border-color: var(--sbh-control-hover); outline: none; }
.sbh-bg-tile[aria-checked="true"] { outline: 2px solid var(--sbh-control-text); outline-offset: 1px; }
.sbh-bg-remove {
  position: absolute;
  top: -5px;
  right: -5px;
  display: none;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--sbh-panel-bg);
  color: inherit;
  box-shadow: 0 0 0 1px var(--sbh-panel-border);
  cursor: pointer;
}
.sbh-bg-tiles:not([aria-disabled="true"]) .sbh-bg-image:hover .sbh-bg-remove { display: grid; }
.sbh-tag { flex: none; margin-left: auto; padding: 1px 5px; border: 1px solid var(--sbh-panel-border); border-radius: 5px; font-size: 10px; opacity: 0.75; }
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
.sbh-failure-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.sbh-dock .sbh-failure { gap: 8px; height: auto; padding: 8px 4px; }
.sbh-dock .sbh-failure p { font-size: 14px; overflow-wrap: anywhere; }
.sbh-dock .sbh-failure-actions { gap: 6px; }
.sbh-dock .sbh-failure-actions .sbh-text-button { padding: 5px 9px; font-size: 13px; }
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
.sbh-window > .sbh-body { grid-area: 2 / 1 / 4 / 2; isolation: isolate; }
.sbh-window > .sbh-footer { grid-area: 3 / 1 / 4 / -1; pointer-events: none; }
/* Only floating controls need their gradients over the tiles. */
.sbh-window--auto > .sbh-body { grid-row: 1 / -1; z-index: -2; }
.sbh-window--auto > .sbh-header { pointer-events: none; }
.sbh-window--auto > .sbh-header > * { pointer-events: auto; }
.sbh-window--auto .sbh-stage-fade, .sbh-backdrop-image ~ .sbh-body .sbh-stage-fade { display: none; }
/* While the grid scrolls: tiles ease out over a band starting above the controls. */
.sbh-stage-fade {
  position: absolute;
  z-index: 3;
  left: 0;
  right: 0;
  bottom: 0;
  height: calc(var(--sbh-footer-height, 0px) + 72px);
  pointer-events: none;
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--sbh-stage-bg) 0%, transparent) 0%,
    color-mix(in srgb, var(--sbh-stage-bg) 3%, transparent) 10%,
    color-mix(in srgb, var(--sbh-stage-bg) 9%, transparent) 20%,
    color-mix(in srgb, var(--sbh-stage-bg) 18%, transparent) 30%,
    color-mix(in srgb, var(--sbh-stage-bg) 30%, transparent) 40%,
    color-mix(in srgb, var(--sbh-stage-bg) 44%, transparent) 50%,
    color-mix(in srgb, var(--sbh-stage-bg) 59%, transparent) 60%,
    color-mix(in srgb, var(--sbh-stage-bg) 73%, transparent) 70%,
    color-mix(in srgb, var(--sbh-stage-bg) 85%, transparent) 80%,
    color-mix(in srgb, var(--sbh-stage-bg) 94%, transparent) 90%,
    color-mix(in srgb, var(--sbh-stage-bg) 100%, transparent) 100%
  );
}
.sbh-window > .sbh-footer > .sbh-controls, .sbh-footer-end > * { pointer-events: auto; }
.sbh-window > .sbh-body > .sbh-stage { padding-bottom: calc(12px + var(--sbh-footer-height, 0px)); }
.sbh-main-grid--scroll { overflow-x: hidden; overflow-y: auto; bottom: calc(-12px - var(--sbh-footer-height, 0px)); }
.sbh-grid-end { position: absolute; left: 0; width: 1px; height: calc(12px + var(--sbh-footer-height, 0px)); }
.sbh-window--sidebar { grid-template-columns: minmax(0, 1fr) var(--sbh-sidebar-width, 400px); }
.sbh-sidebar {
  position: relative;
  grid-column: 2;
  grid-row: 2;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  margin: 4px 12px 6px 0;
  overflow: hidden;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 14px;
  background: var(--dt_color-base-pry, #1a1d21);
  color: var(--dt_color-content-pry, #ffffff);
  line-height: normal;
}
/* On its way out the call already has its space back. */
.sbh-sidebar[inert]:not(.sbh-sidebar--overlay) {
  position: absolute;
  z-index: 3;
  inset: 0 0 0 auto;
  grid-area: 2 / 1 / 3 / -1;
  box-sizing: border-box;
  width: calc(var(--sbh-sidebar-width, 400px) - 12px);
}
.sbh-sidebar--overlay {
  z-index: 3;
  grid-column: 1 / -1;
  margin: 4px 12px 6px;
  box-shadow: 0 12px 32px #0006;
}
.sbh-thread { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.sbh-thread > .p-flexpane { flex: 1 1 auto; min-height: 0; }
.sbh-sidebar-resize {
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
.sbh-sidebar-resize::after {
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
.sbh-sidebar-resize:hover::after, .sbh-sidebar-resize[data-dragging]::after, .sbh-sidebar-resize:focus-visible::after { opacity: 1; }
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
.sbh-canvas { position: relative; flex: 1; min-height: 0; overflow: auto; background: var(--dt_color-base-pry); }
.sbh-notes-info { padding: 12px 18px; }
.sbh-people { display: flex; flex-direction: column; min-height: 0; flex: 1 1 auto; }
.sbh-sidebar-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 12px 8px 18px; }
.sbh-sidebar-header h2 { margin: 0; font-size: 18px; font-weight: 900; }
.sbh-sidebar-count { margin-left: 4px; font-weight: 400; opacity: 0.6; }
.sbh-people-invite { display: inline-flex; align-items: center; justify-content: center; gap: 8px; margin: 4px 16px 8px; }
.sbh-people-invite:disabled { cursor: default; opacity: 0.45; }
.sbh-people-scroll { flex: 1 1 auto; min-height: 0; padding: 0 8px 12px; overflow-y: auto; }
.sbh-people-list { margin: 0; padding: 0; list-style: none; }
.sbh-person { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 10px; }
.sbh-person:hover { background: var(--sbh-control-bg); }
.sbh-person-avatar {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  overflow: hidden;
  /* Rounded squares, like Slack's own avatars. */
  border-radius: 22%;
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
}
.sbh-person--speaking .sbh-person-avatar { box-shadow: 0 0 0 2px var(--dt_color-base-pry, #1a1d21), 0 0 0 4px var(--sbh-speaking-ring); }
.sbh-person-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sbh-person-name { display: grid; flex: 1 1 auto; min-width: 0; font-size: 14px; }
.sbh-person-name > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-person-pronouns { font-size: 12px; opacity: 0.6; }
.sbh-person-status { display: inline-flex; flex: none; align-items: center; gap: 8px; opacity: 0.8; }
.sbh-person-muted { color: var(--dt_color-content-imp, #e01e5a); }
.sbh-person-hand { color: var(--sbh-success); }
.sbh-person--away .sbh-person-avatar, .sbh-person--away .sbh-person-name { opacity: 0.6; }
.sbh-person-away { font-size: 13px; opacity: 0.7; }
.sbh-people-heading { margin: 16px 10px 4px; font-size: 13px; font-weight: 700; opacity: 0.7; }
.sbh-captions { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.sbh-captions-actions { display: inline-flex; gap: 2px; }
.sbh-captions-actions .sbh-icon-button:disabled { cursor: default; opacity: 0.4; background: transparent; }
.sbh-captions-search {
  display: flex; align-items: center; gap: 8px; margin: 2px 16px 10px; padding: 0 6px 0 10px; height: 40px; flex:none;
  border: 1px solid var(--dt_color-otl-pry, #ffffff2e); border-radius: 8px;
  background: color-mix(in srgb, currentColor 4%, transparent); cursor: text;
}
.sbh-captions-search:hover { border-color: var(--dt_color-otl-sec, #ffffff4d); }
.sbh-captions-search:focus-within {
  border-color: var(--dt_color-content-hgl-1, #1d9bd1);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dt_color-content-hgl-1, #1d9bd1) 30%, transparent);
}
.sbh-captions-search > svg { flex: none; opacity: 0.55; }
.sbh-captions-clear {
  display: grid; place-items: center; flex: none; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px;
  background: transparent; color: inherit; opacity: 0.6; cursor: pointer;
}
.sbh-captions-clear:hover, .sbh-captions-clear:focus-visible { opacity: 1; background: color-mix(in srgb, currentColor 10%, transparent); outline: none; }
.sbh-captions-search input {
  flex: 1 1 auto; min-width: 0; padding: 0; border: 0; outline: none; background: transparent; color: inherit; font: inherit; font-size: 14px;
}
.sbh-captions-count { flex: none; font-size: 12px; opacity: 0.55; white-space: nowrap; }
.sbh-captions-list { flex: 1 1 auto; min-height: 0; padding: 4px 0 12px; overflow-y: auto; user-select: text; }
.sbh-captions-notice { margin: 12px 20px; font-size: 13px; line-height: 1.4; opacity: 0.65; text-align: center; }
.sbh-tx-group { padding: 4px 0; }
.sbh-tx-line, .sbh-tx-event {
  display: grid; grid-template-columns: 36px minmax(0, 1fr); column-gap: 8px; padding: 2px 16px;
}
.sbh-tx-line:hover, .sbh-tx-event:hover { background: color-mix(in srgb, currentColor 6%, transparent); }
.sbh-tx-line--first { padding-top: 6px; }
.sbh-tx-line > .sbh-tx-text { grid-column: 2; }
.sbh-tx-gutter { display: flex; justify-content: flex-end; align-items: flex-start; }
.sbh-tx-line--first .sbh-tx-gutter { justify-content: flex-start; padding-top: 2px; }
.sbh-tx-gutter-time { font-size: 11px; line-height: 22px; opacity: 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sbh-tx-line:hover .sbh-tx-gutter-time, .sbh-tx-line:focus-within .sbh-tx-gutter-time { opacity: 0.6; }
.sbh-tx-body { min-width: 0; }
.sbh-tx-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.sbh-profile-link { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: inherit; cursor: pointer; }
.sbh-profile-link:focus-visible { outline: 2px solid var(--dt_color-content-hgl-1, #1d9bd1); outline-offset: 2px; border-radius: 4px; }
.sbh-tx-name:hover { text-decoration: underline; }
.sbh-tx-head .sbh-tx-name { min-width: 0; overflow: hidden; font-size: 15px; font-weight: 900; text-overflow: ellipsis; white-space: nowrap; }
.sbh-tx-event .sbh-tx-name { font-weight: 700; max-width: 100%; overflow-wrap: anywhere; }
.sbh-person-profile { display: flex; flex: 1; align-items: center; gap: 12px; min-width: 0; text-align: left; }
.sbh-profile-link.sbh-photo-link { display: block; width: 100%; height: 100%; outline-offset: -3px; }
.sbh-photo-layer:not([inert]) ~ .sbh-caption { pointer-events: none; }
.sbh-pill .sbh-profile-link { display: block; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.sbh-person-profile:hover strong, .sbh-pill .sbh-profile-link:hover, .sbh-speaker-name:hover { text-decoration: underline; }
.sbh-mini-profile, .sbh-card-profile { display: flex; }
.sbh-footer[data-captions] { --sbh-speaker-lift: min(216px, 30vh + 38px); }
.sbh-hidden-speakers {
  position: absolute; left: 0; bottom: calc(100% + var(--sbh-speaker-lift, 64px)); z-index: 2;
  display: flex; align-items: center; gap: 9px; width: max-content; max-width: min(260px, 100vw - 40px);
  padding: 5px 12px 5px 5px; border-radius: 999px; box-sizing: border-box;
  background: var(--sbh-pill-bg); color: var(--sbh-pill-text); font-size: 15px;
  pointer-events: none;
}
@container speaker-slot (min-width: 164px) and (height > 0px) {
  .sbh-hidden-speakers { bottom: 50%; transform: translateY(50%); max-width: 100%; }
  .sbh-window:not(.sbh-window--auto) .sbh-hidden-speakers { background: transparent; color: inherit; }
  .sbh-backdrop-image ~ .sbh-footer .sbh-hidden-speakers { background: var(--sbh-pill-bg); color: var(--sbh-pill-text); }
}
.sbh-pip-media .sbh-hidden-speakers { bottom: 58px; left: 12px; }
.sbh-hidden-speaker { display: flex; flex: none; border-radius: 50%; pointer-events: auto; }
.sbh-hidden-speaker + .sbh-hidden-speaker { margin-left: -15px; box-shadow: 0 0 0 2px var(--sbh-stage-bg); }
.sbh-hidden-speaker .sbh-person-avatar { width: 32px; height: 32px; font-size: 12px; border-radius: 50%; }
.sbh-hidden-speaker:is(:hover, :focus-visible) { outline: 2px solid var(--sbh-speaking-ring); z-index: 1; }
.sbh-hidden-speakers:not([data-paused]) .sbh-hidden-speaker { box-shadow: 0 0 0 2px var(--sbh-speaking-ring); }
.sbh-hidden-speakers strong { display: flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; }
.sbh-hidden-speaker-name { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: auto; }
.sbh-hidden-speaker-name:hover { text-decoration: underline; }
@container speaker-slot (width < 210px) {
  .sbh-hidden-speakers { gap: 6px; font-size: 13px; padding-right: 7px; }
  .sbh-hidden-speaker .sbh-person-avatar { width: 26px; height: 26px; font-size: 11px; }
}
.sbh-hidden-speakers[data-paused] { opacity: .7; }
@media (prefers-reduced-motion: no-preference) {
  .sbh-hidden-speakers[data-paused] { animation: sbh-speaker-fade 1.5s forwards; }
}
@keyframes sbh-speaker-fade { 0% { opacity: 1; } 20%, 85% { opacity: .7; } 100% { opacity: 0; } }
.sbh-tx-gutter > .sbh-profile-link { display: flex; border-radius: 22%; }
.sbh-captions-saved {
  display: flex; align-items: center; gap: 8px; margin: 0 16px 8px; padding: 4px 4px 4px 10px; border-radius: 8px;
  background: var(--sbh-control-bg); font-size: 13px; line-height: 1.4;
}
.sbh-captions-saved > :last-child { flex: none; width: 22px; height: 22px; margin-left: auto; }
.sbh-captions-show { padding: 0; border: 0; background: none; color: var(--dt_color-content-hgl-1, #1d9bd1); font: inherit; font-weight: 700; cursor: pointer; }
.sbh-captions-show:hover { text-decoration: underline; }
.sbh-tx-time { flex: none; font-size: 12px; opacity: 0.6; white-space: nowrap; }
.sbh-tx-text { margin: 0; font-size: 15px; line-height: 22px; overflow-wrap: anywhere; }
.sbh-tx-event { padding-top: 4px; padding-bottom: 4px; }
.sbh-tx-event .sbh-tx-gutter { align-items: center; height: 20px; opacity: 0.55; }
.sbh-tx-event .sbh-tx-text { font-size: 13px; line-height: 20px; opacity: 0.75; }
.sbh-tx-event .sbh-tx-time { margin-left: 6px; font-size: 11px; }
.sbh-tx-match { background: color-mix(in srgb, var(--dt_color-content-hgl-1, #1d9bd1) 10%, transparent); }
.sbh-tx-context { opacity: 0.6; }
.sbh-tx-day { position: relative; margin: 12px 0 4px; text-align: center; font-size: 13px; font-weight: 700; }
.sbh-tx-day::before { content: ''; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px solid var(--sbh-panel-border); }
.sbh-tx-day span {
  position: relative; display: inline-block; padding: 2px 14px; border: 1px solid var(--sbh-panel-border);
  border-radius: 999px; background: var(--dt_color-base-pry, #1a1d21);
}
.sbh-tx-gap { padding: 0 16px 0 60px; line-height: 16px; opacity: 0.45; }
.sbh-captions mark { border-radius: 2px; background: #f2c74466; color: inherit; }
.sbh-caption-partial {
  text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 3px;
  text-decoration-color: color-mix(in srgb, currentColor 55%, transparent);
}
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
.sbh-control-badge--count { background: var(--sbh-control-text); color: var(--sbh-stage-bg); }
.sbh-control-badge:empty { min-width: 12px; width: 12px; height: 12px; padding: 0; }
/* Picture in picture fills its own small window: video above, the card along the bottom. */
.sbh-pip { display: flex; flex-direction: column; cursor: grab; user-select: none; }
.sbh-pip-document, .sbh-pip-document body { background: transparent !important; }
.sbh-pip-document .sbh-pip { border-radius: 16px; }
/* On hover, or while you're in it by keyboard. Touch screens can't hover, so there it stays. */
.sbh-mini-switch {
  position: absolute; z-index: 3; top: 8px; left: 50%; margin: 0; translate: -50% 0;
  background: var(--sbh-stage-bg); color: var(--sbh-control-text); box-shadow: 0 2px 10px #0006; cursor: default;
  transition: opacity 0.15s ease, translate 0.15s ease;
}
.sbh-mini-switch.sbh-share-switch .sbh-focus-menu {
  left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 16px);
  max-height: calc(100vh - 124px); overflow-y: auto;
}
.sbh-dock .sbh-mini-switch.sbh-share-switch .sbh-focus-menu { top: auto; bottom: calc(100% + 8px); max-width: 240px; }
@media (any-hover: hover) {
  :is(.sbh-pip, .sbh-dock):not(:hover, [data-dragging]) .sbh-mini-switch:not(:has(:focus-visible, [aria-expanded="true"])) {
    opacity: 0; translate: -50% -6px; pointer-events: none;
  }
}
@media (prefers-reduced-motion: reduce) { .sbh-mini-switch { transition: none; } }
.sbh-pip--expanded .sbh-pip-media { position: relative; flex: 1; min-height: 0; }
.sbh-pip-media .sbh-mini, .sbh-pip-media .sbh-stage { position: absolute; inset: 0; }
.sbh-pip .sbh-card { height: 56px; padding: 0 10px 0 6px; border-radius: 0; background: var(--sbh-stage-bg); cursor: inherit; }
.sbh-pip:not(.sbh-pip--expanded) .sbh-card { flex: 1; }
.sbh-pip .sbh-card-controls { padding: 0 10px 10px; background: var(--sbh-stage-bg); }
.sbh-pip[data-dragging] { cursor: grabbing; }
.sbh-pip .sbh-card-controls .sbh-menu { right: 10px; max-height: min(420px, calc(100vh - 66px)); }
.sbh-pip-status { display: none; }
.sbh-pip[data-hover-controls] .sbh-pip-status { display: flex; flex: none; gap: 6px; margin-left: auto; }
.sbh-pip-status > span { display: flex; }
.sbh-pip-muted { color: var(--sbh-danger); }
.sbh-pip[data-hover-controls] .sbh-card-controls {
  position: absolute;
  inset: auto 54px 0 60px;
  height: var(--sbh-card-height, 100%);
  padding: 0;
  align-items: center;
  opacity: 0;
  pointer-events: none;
}
.sbh-pip[data-hover-controls].sbh-pip--expanded .sbh-card-controls { left: 12px; height: 56px; }
.sbh-pip[data-hover-controls][data-menu-below] .sbh-card-controls { top: 0; bottom: auto; }
.sbh-pip[data-hover-controls][data-menu-below] .sbh-card { flex: 0 0 var(--sbh-card-height); }
.sbh-pip[data-hover-controls] .sbh-card-controls .sbh-menu { right: -44px; bottom: 100%; }
.sbh-pip[data-hover-controls][data-menu-below] .sbh-card-controls .sbh-menu { left: -50px; bottom: auto; }
.sbh-pip[data-hover-controls]:is(:hover, [data-dragging]) .sbh-card-controls,
.sbh-pip[data-hover-controls] .sbh-card-controls:has(:focus-visible, [aria-expanded="true"]) {
  opacity: 1;
  pointer-events: auto;
}
/* A message stays readable under the pointer, unless a menu is open. */
.sbh-pip[data-hover-controls] .sbh-card[data-notice] + .sbh-card-controls:not(:has([aria-expanded="true"])) {
  opacity: 0;
  pointer-events: none;
}
.sbh-pip[data-single-row] { flex-direction: row; align-items: center; }
.sbh-pip[data-single-row][data-menu-below] { align-items: flex-start; }
.sbh-pip[data-single-row] .sbh-card { min-width: 0; height: var(--sbh-card-height, 100%); padding-right: 6px; }
.sbh-pip[data-single-row] .sbh-card-controls { flex: 0 0 clamp(230px, 48%, 380px); align-items: center; height: var(--sbh-card-height, 100%); padding: 0 10px 0 0; box-sizing: border-box; }
.sbh-pip[data-single-row] .sbh-card-controls .sbh-menu { min-width: min(300px, 100vw - 20px); }
@media (max-width: 475px) {
  .sbh-pip[data-single-row] .sbh-card-main { display: none; }
  .sbh-pip[data-single-row] .sbh-card { justify-content: center; }
  .sbh-pip[data-single-row] .sbh-card-controls { flex-basis: calc(100% - 58px); }
  .sbh-pip[data-single-row] .sbh-card[data-notice] .sbh-card-main { display: flex; }
  .sbh-pip[data-single-row] .sbh-card[data-notice] + .sbh-card-controls:not(:has([aria-expanded="true"])) { display: none; }
}
.sbh-pip[data-menu-below]:not([data-single-row], [data-hover-controls]) .sbh-card { flex: 0 0 calc(var(--sbh-card-height) - 46px); }
.sbh-pip[data-menu-below]:not([data-single-row], [data-hover-controls]) .sbh-card-controls .sbh-menu { left: 10px; }
.sbh-pip[data-menu-below] .sbh-card-controls .sbh-menu {
  top: 100%; bottom: auto; max-width: none;
  max-height: calc(100vh - var(--sbh-card-height) - 10px);
}
.sbh-dock {
  position: absolute;
  z-index: 999;
  left: 8px;
  bottom: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  /* Slack registers this with inherits: false, so pull it from the layout explicitly. */
  --ia4-layout-sidebar-width: inherit;
  width: max(240px, calc(var(--ia4-layout-sidebar-width, 276px) - 16px));
  padding: 6px;
  box-sizing: border-box;
  border-radius: 16px;
  background: var(--sbh-stage-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3), 0 0 0 1px var(--sbh-panel-border);
  font-family: Slack-Lato, Lato, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 15px;
  line-height: 1.4;
}
.sbh-dock .sbh-card { height: 52px; gap: 6px; padding: 0 0 0 2px; background: transparent; }
.sbh-dock .sbh-card-main { gap: 8px; }
.sbh-dock .sbh-card-action { width: 32px; height: 32px; border-radius: 9px; }
.sbh-dock .sbh-card-controls { box-sizing: border-box; height: 38px; padding: 0 2px 2px; }
.sbh-dock .sbh-card-controls .sbh-menu { right: 2px; }
.sbh-dock[data-compact] .sbh-card-controls { height: 0; margin-top: -6px; padding: 0 2px; overflow: clip; opacity: 0; visibility: hidden; }
@media (prefers-reduced-motion: no-preference) {
  .sbh-dock .sbh-card-controls { transition: height 160ms ease, margin 160ms ease, padding 160ms ease, opacity 120ms ease, visibility 160ms; }
}
/* Edge to edge across the card; the dock's padding only frames the rows below. */
.sbh-dock .sbh-mini { aspect-ratio: 16 / 9; margin: -6px -6px 0; border-radius: 16px 16px 0 0; }
.sbh-card {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  box-sizing: border-box;
  border-radius: 16px;
  user-select: none;
  touch-action: none;
  cursor: pointer;
}
.sbh-card-main {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 4px;
}
.sbh-card-text { display: grid; min-width: 0; line-height: 1.3; }
.sbh-card-text > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-card:is([data-notice], [data-quiet-notice]) .sbh-card-text strong {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  font-size: 13px; font-weight: 700; white-space: normal; text-align: left;
}
.sbh-card:is([data-notice], [data-quiet-notice]) .sbh-card-text > button:not(.sbh-subtitle) { white-space: normal; }
.sbh-card[data-notice] :is(.sbh-subtitle, .sbh-card-avatar-button, .sbh-card-face, .sbh-card-profile, .sbh-pip-status) { display: none; }
.sbh-card[data-quiet-notice] .sbh-subtitle { display: none; }
.sbh-card-text strong { font-size: 15px; font-weight: 900; }
.sbh-card-more { flex: none; font-size: 12px; font-weight: 700; opacity: .7; }
.sbh-card-action {
  position:relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: var(--sbh-control-bg);
  color: var(--sbh-control-text);
  cursor: pointer;
}
.sbh-card-action:hover:not(:disabled) { background: var(--sbh-control-hover); }
.sbh-card-action:disabled { cursor: default; opacity: 0.45; }
.sbh-card-action--off, .sbh-card-action--off:hover:not(:disabled) {
  background: color-mix(in srgb, var(--sbh-danger) 28%, var(--sbh-stage-bg));
  color: color-mix(in srgb, var(--sbh-danger) 55%, var(--sbh-control-text));
}
.sbh-card-action--active, .sbh-card-action--active:hover:not(:disabled) { background: var(--sbh-control-text); color: var(--sbh-stage-bg); }
.sbh-card-action--danger, .sbh-card-action--danger:hover:not(:disabled) { background: var(--sbh-danger); color: #ffffff; }
.sbh-card-action--active:hover:not(:disabled), .sbh-card-action--danger:hover:not(:disabled) { filter: brightness(1.12); }
.sbh-card-action[aria-expanded="true"] { background: var(--sbh-control-hover); }
.sbh-card-controls { position: relative; display: flex; flex: none; gap: 6px; }
.sbh-card-controls > *, .sbh-card-controls .sbh-card-action { flex: 1; min-width: 0; }
.sbh-card-controls .sbh-card-action { width: auto; height: 36px; border-radius: 10px; }
/* More's menu lines up with the row's end, not the button. */
.sbh-card-controls .sbh-menu-anchor { position: static; }
.sbh-avatar {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  overflow: hidden;
  /* Rounded squares, like Slack's own avatars. */
  border-radius: 22%;
  color: #ffffff;
  font-weight: 900;
  box-shadow: 0 0 0 0 transparent;
  transition: box-shadow 0.15s ease;
}
.sbh-avatar img, .sbh-avatar-initials { display: grid; place-items: center; width: 100%; height: 100%; object-fit: cover; }
.sbh-card-face { position: relative; display: flex; flex: none; }
.sbh-card-face-video {
  position: absolute;
  inset: 4px;
  overflow: hidden;
  border-radius: 22%;
  pointer-events: none;
}
.sbh-card-face-video .sbh-video { position: absolute; inset: 0; object-fit: cover; background: transparent; }
.sbh-avatar--speaking { box-shadow: 0 0 0 2px var(--sbh-stage-bg), 0 0 0 4px var(--sbh-live); }
.sbh-card .sbh-avatar { margin: 4px; }
.sbh-card--expanded .sbh-card-main { padding-left: 8px; }
/* The card's small view: one share, or up to four people in a 2×2 grid, the third spanning the bottom row. */
.sbh-mini {
  position: relative;
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: minmax(0, 1fr);
  gap: 4px;
  overflow: hidden;
  background: var(--sbh-stage-bg);
}
.sbh-mini:not(.sbh-mini--1) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sbh-mini--3 > :last-child { grid-column: span 2; }
.sbh-mini-cell {
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--sbh-tile-bg);
}
.sbh-mini-cell .sbh-video { position: absolute; inset: 0; }
.sbh-mini:not(.sbh-mini--1) .sbh-mini-cell:not(.sbh-mini-cell--share) .sbh-video { object-fit: cover; }
.sbh-mini-cell--speaking::after {
  content: '';
  position: absolute;
  inset: 0;
  box-shadow: inset 0 0 0 3px var(--sbh-speaking-ring);
  pointer-events: none;
}
.sbh-mini-more { background: var(--sbh-control-bg); color: var(--sbh-control-text); font-size: 15px; font-weight: 700; }
.sbh-mini:not(.sbh-mini--1) .sbh-speaker-name { left: 4px; bottom: 4px; max-width: calc(100% - 8px); padding: 1px 6px; border-radius: 5px; font-size: 11px; }
.sbh-speaker-name {
  position: absolute;
  left: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 16px);
  padding: 2px 8px;
  overflow: hidden;
  border-radius: 6px;
  background: #000000a0;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sbh-cc {
  position: absolute;
  z-index: 4;
  left: 0;
  bottom: var(--sbh-caption-bottom, 0px);
  display: flex;
  flex-direction: column;
  max-width: 100%;
  padding: 8px 14px;
  box-sizing: border-box;
  border-radius: 12px;
  background: rgb(12 12 16 / 78%);
  color: white;
  line-height: 1.4;
  pointer-events: none;
}
.sbh-window[data-idle] .sbh-cc { bottom: 0; }
.sbh-cc-resize { position: absolute; right: 0; top: 0; bottom: 0; width: 14px; pointer-events: auto; cursor: ew-resize; touch-action: none; }
.sbh-cc-resize::after { content: ""; position: absolute; inset: 21% 5px; background: currentColor; border-radius: 3px; opacity: .2; }
.sbh-cc-resize:is(:hover,:active,:focus-visible)::after { opacity: 1; }
.sbh-cc-viewport { display: flex; align-items: flex-end; min-height: 0; overflow: clip; }
.sbh-cc-viewport[data-overflow] { mask-image: linear-gradient(transparent, black clamp(0px, 100% - 1.4em, 18px)); }
.sbh-cc-lines { width: 100%; min-width: 0; }
.sbh-cc-line { margin: 0; overflow-wrap: anywhere; }
.sbh-cc-line:not(:last-child) { opacity: 0.65; margin-bottom: 4px; }
.sbh-cc-name {
  display: inline-block;
  max-width: 65%;
  margin-right: 6px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  vertical-align: bottom;
  font-weight: 700;
  opacity: 0.8;
  pointer-events: auto;
}
.sbh-cc-name:hover { opacity: 1; text-decoration: underline; }
.sbh-body { position: relative; }
.sbh-settings {
  --sbh-field-bg: var(--dt_color-base-pry, #1a1d21);
  --sbh-field-border: var(--dt_color-otl-pry, #ffffff2e);
  --sbh-error-text: var(--dt_color-content-imp, #ffd6e0);
  box-sizing:border-box;display:grid;grid-template-columns:154px minmax(0,1fr);
  grid-template-rows:minmax(0,1fr);min-height:0;height:100%;overflow:hidden;
  background:var(--sbh-stage-bg);color:var(--sbh-control-text);font-size:14px;line-height:1.4;
}
.sbh-customize { display:flex; align-items:center; flex-direction:column; gap:8px; text-align:center; padding:28px 20px; }
.sbh-customize > span { display:grid; place-items:center; width:44px; height:44px; border-radius:12px; margin-bottom:4px; background:var(--dt_color-base-sec, #8882); color:var(--dt_color-content-hgl-1,inherit); }
.sbh-customize > p { margin:0 0 10px; max-width:360px; color:var(--dt_color-content-sec,inherit); font-size:14px; line-height:1.45; }
.sbh-settings-dialog{
  box-sizing:border-box; width:min(850px,calc(100vw - 24px));height:min(660px,calc(100dvh - 32px));
  max-width:none;max-height:none;margin:auto;padding:0;border:1px solid var(--sbh-panel-border);border-radius:14px;
  background:var(--sbh-stage-bg);color:var(--sbh-control-text);box-shadow:0 18px 60px #0006;overflow:hidden;
  font-family:Slack-Lato,Lato,system-ui,sans-serif;
}
.sbh-settings-dialog[open]{display:flex;flex-direction:column}
.sbh-settings-dialog::backdrop{background:#0008}
.sbh-settings-heading{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:15px 18px 15px 22px;border-bottom:1px solid var(--sbh-panel-border)}
.sbh-settings-heading h1{flex:1;margin:0;font-size:20px;line-height:1.3;font-weight:900}
.sbh-prefs{container-type:inline-size;min-height:0;flex:1;overflow:auto;overscroll-behavior:contain}
.sbh-pins label:has(input:disabled){opacity:.5;cursor:default}
.sbh-settings-body select{padding:7px 10px;box-sizing:border-box;border:1px solid var(--sbh-field-border);background:var(--sbh-field-bg);color:inherit;border-radius:7px;font:inherit;min-width:0;max-width:100%}

.sbh-settings h2,.sbh-settings h3,.sbh-settings p{margin:0}
.sbh-settings h2{font-size:21px;line-height:1.3;font-weight:800}
.sbh-settings h3{font-size:15px;font-weight:700}
.sbh-settings nav{display:flex;flex-direction:column;gap:3px;overflow:auto;background:var(--sbh-panel-bg);padding:12px 8px;border-right:1px solid var(--sbh-panel-border)}
.sbh-settings nav button,.sbh-modes button{cursor:pointer;border:0;background:none;color:inherit;font:inherit;display:flex;gap:8px;align-items:center;text-align:left;padding:8px;border-radius:7px;overflow-wrap:anywhere}
.sbh-settings nav h3{font-size:12px;opacity:.68;margin:14px 8px 5px}
.sbh-settings nav hr{margin:auto 8px 8px;border:0;border-top:1px solid var(--sbh-panel-border)}
.sbh-settings nav button:hover,.sbh-modes button:hover{background:var(--sbh-control-hover)}
.sbh-settings nav button[aria-current=true],.sbh-modes button[aria-pressed=true]{background:var(--sbh-speaking-glow);color:var(--sbh-speaking-ring);font-weight:700}
.sbh-settings-body{display:flex;flex-direction:column;gap:15px;min-width:0;min-height:0;padding:20px;overflow:auto;overscroll-behavior:contain}
.sbh-settings-body>*{flex-shrink:0}
.sbh-settings-body .sbh-camera-preview{width:min(100%,316px);margin:auto;aspect-ratio:16/9}
.sbh-settings-body .sbh-menu-section+.sbh-menu-section{margin-top:0}
.sbh-audio-test { display:grid; gap:10px; padding:14px; border-radius:10px; border:1px solid var(--sbh-panel-border); }
.sbh-audio-test .sbh-level { flex:1; }
.sbh-audio-test .sbh-level i { flex:1; }
.sbh-test-buttons { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.sbh-settings-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
:is(.sbh-settings-body, .sbh-theme) .sbh-settings-toggle{display:flex;align-items:center;flex-direction:row-reverse;justify-content:space-between;padding:4px 0}
:is(.sbh-settings-body, .sbh-theme) .sbh-settings-toggle input{margin:0;appearance:none;width:34px;height:20px;border:0;border-radius:12px;background:color-mix(in srgb,currentColor 35%,transparent);cursor:pointer;flex:none;padding:0}
.sbh-sound-options { display:flex; flex-direction:column; gap:15px; margin:0; padding:0; border:0; min-width:0; }
.sbh-sound-options:disabled { opacity:.55; }
.sbh-sound-options:disabled .sbh-settings-toggle, .sbh-sound-options input:disabled { cursor:default; }
.sbh-settings-toggle input:checked{background:var(--sbh-success)}
.sbh-settings-toggle input::after{display:block;content:'';background:white;width:16px;height:16px;margin:2px;border-radius:50%;box-shadow:0 1px 2px #0002}
.sbh-settings-toggle input:checked::after{transform:translateX(14px)}
.sbh-modes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
.sbh-modes button{font-size:12px;padding:5px;flex-direction:column;text-align:center;line-height:1.25}
.sbh-pip-modes { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sbh-pip-modes button { justify-content: flex-end; height: 87px; }
.sbh-pip-sample {
  display: flex; flex-direction: column; gap: 4px; padding: 4px; border-radius: 5px;
  width: min(74px, 85%); margin: auto; background: var(--sbh-panel-bg); border: 1px solid var(--sbh-panel-border);
}
.sbh-pip-sample--bar { width: min(126px, 90%); flex-direction: row; align-items: center; }
.sbh-pip-sample-info { display: flex; gap: 4px; align-items: center; flex: 1; }
.sbh-pip-sample-info::before { content: ''; width: 10px; height: 10px; border-radius: 3px; background: #62af92; }
.sbh-pip-sample-info::after { content: ''; width: 48%; height: 2px; background: currentColor; box-shadow: 0 4px currentColor; opacity: .6; margin-bottom: 4px; }
.sbh-pip-sample-controls { display: flex; gap: 2px; flex: 1; }
.sbh-pip-sample-controls i { flex: 1; height: 7px; border-radius: 2px; background: var(--sbh-control-hover); }
.sbh-pip-sample-controls i:last-child { background: var(--sbh-danger); }
.sbh-pip-sample-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
.sbh-pip-sample-grid i { height: 10px; border-radius: 2px; }
.sbh-pip-sample-grid i:first-child { background: #62af92; }
.sbh-pip-sample-grid i:nth-child(2) { background: #948ac0; }
.sbh-pip-sample-grid i:nth-child(3) { background: #c98779; }
.sbh-pip-sample-grid i:last-child { background: #658fb6; }
.sbh-pip-sample--video .sbh-pip-sample-info { display: none; }
.sbh-mode{width:100%;position:relative;border-radius:6px;aspect-ratio:1.55;background:linear-gradient(90deg,#80879966 24%,#80879924 24%);border:1px solid #8885}
.sbh-mode span{display:grid;position:absolute;inset:12% 6% 10% 31%;padding:3px;background:var(--sbh-stage-bg);border-radius:4px;grid-template-columns:1fr 1fr;gap:2px}
.sbh-mode--minimized span{inset:55% 52% 6% 6%}
.sbh-mode--separate span{inset:24% -3% -3% 36%;box-shadow:0 2px 8px #0005}
.sbh-mode--pip span{inset:52% 4% 5% 55%}
.sbh-mode i{background:#62af92;border-radius:2px}
.sbh-mode i:nth-child(2){background:#948ac0}
.sbh-mode i:nth-child(3){background:#c98779}
.sbh-mode i:last-child{background:#658fb6}
.sbh-editor { grid-template-columns: 205px minmax(0,1fr); }
.sbh-editor nav button { flex-shrink:0; }
.sbh-editor .sbh-settings-body { gap:12px; }
.sbh-editor .sbh-code { flex:1 0 auto; }
.sbh-editor .sbh-effect-actions button:last-child { background: var(--sbh-success); color:white; }
.sbh-editor .sbh-effect-actions button:disabled { opacity:0.6; }
.sbh-editor .sbh-code-gutter { border:0; border-radius:0; border-right:1px solid var(--sbh-field-border); }
.sbh-editor nav i{height:20px;width:20px;border-radius:5px;flex:none;background:linear-gradient(45deg,#ad70ae,#5d75c6)}
.sbh-editor [data-effect="builtin:tunnel"]{background:repeating-conic-gradient(#ce6fa9 0 30deg,#40346d 30deg 60deg)}
.sbh-editor [data-effect="builtin:game-boy-camera"]{background:linear-gradient(45deg,#295026,#b5d545)}
.sbh-editor [data-effect="builtin:thermal-camera"]{background:linear-gradient(45deg,#1722c1,#f90748,#fce54e)}
.sbh-editor .sbh-effect-fields label:first-child{display:none}
@container (max-width:565px){
 .sbh-settings{display:flex;flex-direction:column;height:auto;min-height:100%;overflow:visible}
 .sbh-settings>nav{flex-direction:row;flex-wrap:wrap;padding:8px;border:0}
 .sbh-settings>nav h3,.sbh-settings>nav hr,.sbh-editor nav{display:none}
 .sbh-settings>nav button{font-size:13px;padding:6px;gap:4px}
 .sbh-settings-body{padding:14px;overflow:visible}
 .sbh-editor .sbh-code{flex:none}
 .sbh-editor .sbh-effect-fields label:first-child{display:grid}
}
@container (max-width:360px){.sbh-modes:not(.sbh-pip-modes){grid-template-columns:repeat(2,minmax(0,1fr))}.sbh-settings nav svg{display:none}}
.sbh-settings-field { display: grid; gap: 4px; }
.sbh-settings-toggle { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
.sbh-settings-toggle > span { display: grid; gap: 2px; }
.sbh-effect-fields { display: flex; flex-wrap: wrap; gap: 12px; }
.sbh-effect-fields .sbh-settings-field { flex: 1 1 200px; }
.sbh-effect-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.sbh-select {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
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
.sbh-prejoin-backdrop { position: fixed; inset: 0; z-index: 1099; background: #0006; }
.sbh-prejoin {
  position: fixed;
  z-index: 1100;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 300px;
  padding: 10px;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 14px;
  background: var(--sbh-panel-bg);
  color: var(--sbh-control-text);
  box-shadow: 0 14px 36px #0008;
  font-family: Slack-Lato, Lato, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 14px;
  line-height: 1.35;
}
.sbh-prejoin--centered { left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(340px, calc(100vw - 32px)); }
.sbh-prejoin-arrow {
  position: absolute;
  top: -6px;
  width: 10px;
  height: 10px;
  margin-left: -6px;
  border-left: 1px solid var(--sbh-panel-border);
  border-top: 1px solid var(--sbh-panel-border);
  background: var(--sbh-panel-bg);
  transform: rotate(45deg);
}
.sbh-prejoin-title { padding: 2px 4px 4px; font-size: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-prejoin-preview {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: 10px;
  background: var(--sbh-control-bg);
}
.sbh-prejoin-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sbh-prejoin-avatar {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  overflow: hidden;
  border-radius: 25%;
  color: #ffffff;
  font-weight: 700;
}
.sbh-prejoin-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sbh-prejoin-preview > .sbh-prejoin-avatar { margin-bottom: 28px; }
.sbh-prejoin-toggles { position: absolute; left: 0; right: 0; bottom: 10px; display: flex; justify-content: center; gap: 8px; }
.sbh-prejoin-toggle {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: #000000a6;
  color: #ffffff;
  cursor: pointer;
}
.sbh-prejoin-toggle:hover { background: #000000cc; }
.sbh-prejoin-toggle--off, .sbh-prejoin-toggle--off:hover { background: color-mix(in srgb, var(--sbh-danger) 30%, #000000b3); color: #ffb3c4; }
.sbh-prejoin-toggle:focus-visible, .sbh-prejoin-start:focus-visible, .sbh-prejoin-caret:focus-visible {
  outline: 2px solid var(--dt_color-content-hgl-1, #1d9bd1);
  outline-offset: 2px;
}
.sbh-prejoin-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sbh-prejoin-who-toggle {
  display: flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 6px; border: 0; border-radius: 8px;
  background: none; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer;
}
.sbh-prejoin-who-toggle:hover, .sbh-prejoin-who-toggle:focus-visible { background: var(--sbh-control-hover); outline: none; }
.sbh-prejoin-who-toggle > svg { flex: none; margin-left: auto; opacity: 0.7; transition: transform 0.15s ease; }
.sbh-prejoin-who-toggle[aria-expanded="true"] > svg { transform: rotate(180deg); }
.sbh-prejoin-people { display: flex; flex-direction: column; max-height: 180px; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.sbh-prejoin-person {
  display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; padding: 4px 6px; border: 0; border-radius: 8px;
  background: none; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer;
}
.sbh-prejoin-person:hover, .sbh-prejoin-person:focus-visible { background: var(--sbh-control-hover); outline: none; }
.sbh-prejoin-person > .sbh-prejoin-avatar { flex: none; }
.sbh-prejoin-person > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbh-prejoin-stack { display: inline-flex; flex: none; }
.sbh-prejoin-stack .sbh-prejoin-avatar { border: 2px solid var(--sbh-panel-bg); margin-left: -6px; font-size: 9px; }
.sbh-prejoin-stack .sbh-prejoin-avatar:first-child { margin-left: 0; }
.sbh-prejoin-who-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: 0.85; }
.sbh-prejoin-devices { display: flex; flex-direction: column; gap: 6px; }
.sbh-prejoin-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 10px;
  border: 1px solid var(--sbh-panel-border);
  border-radius: 8px;
  background: var(--sbh-log-bg);
  color: inherit;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.sbh-prejoin-switch:hover, .sbh-prejoin-switch:focus-visible { border-color: var(--sbh-control-hover); outline: none; }
.sbh-prejoin-switch[aria-checked="true"] .sbh-switch { background: var(--sbh-success); }
.sbh-prejoin-switch[aria-checked="true"] .sbh-switch::after { left: 14px; }
.sbh-prejoin-devices .sbh-picker-button { padding: 7px 10px; }
.sbh-prejoin-notice { margin: 0; padding: 0 6px; font-size: 12px; color: var(--dt_color-content-imp, #e891a4); }
.sbh-prejoin-actions { position: relative; display: flex; margin-top: 4px; }
.sbh-prejoin-start, .sbh-prejoin-caret {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 0;
  background: var(--dt_color-base-inv-hgl-1, #007a5a);
  color: #ffffff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.sbh-prejoin-start { flex: 1; padding: 8px 14px; border-radius: 9px 0 0 9px; }
.sbh-prejoin-caret { padding: 8px 9px; border-radius: 0 9px 9px 0; background: color-mix(in srgb, var(--dt_color-base-inv-hgl-1, #007a5a) 82%, #000000); }
.sbh-prejoin-start:hover, .sbh-prejoin-caret:hover, .sbh-prejoin-caret[aria-expanded="true"] { filter: brightness(1.12); }
.sbh-prejoin-menu { top: calc(100% + 6px); bottom: auto; min-width: 200px; }
`;
