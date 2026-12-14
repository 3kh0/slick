export const css = `
.slick-nr {
  --nr-line: var(--dt_color-otl-ter, rgba(121,124,129,.3));
  --nr-field: var(--dt_color-otl-pry, #797c81);
  --nr-focus: var(--dt_color-otl-hgl-1, #1d9bd1);
  --nr-hover: var(--dt_color-base-pry-hover, rgba(127,127,127,.08));
  --nr-muted: var(--dt_color-content-sec, #616061);
  display: flex; flex-direction: column; gap: 16px;
  min-width: 0; margin: 0; padding: 16px; border: 0;
  font-size: 15px; line-height: 22px; color: var(--dt_color-content-pry);
}
.slick-nr--draft { padding: 0; }
.slick-nr .nr-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.slick-nr .nr-hint { margin: 0; font-size: 13px; line-height: 18px; color: var(--nr-muted); }
.slick-nr .nr-label { font-size: 13px; font-weight: 700; line-height: 18px; }
.slick-nr .nr-optional { font-weight: 400; color: var(--dt_color-content-ter, #868686); }
.slick-nr .nr-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; margin: 0; }
.slick-nr .nr-head { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.slick-nr .nr-head > .nr-hint { flex: 1 1 260px; }
.slick-nr .nr-button { display: inline-flex; align-items: center; gap: 4px; }
.slick-nr .nr-error { font-size: 13px; color: var(--dt_color-content-imp, #e01e5a); }

.slick-nr .c-input_text { width: 100%; margin: 0; }
.slick-nr .nr-value { flex: 1 1 180px; width: auto; min-width: 120px; }
.slick-nr .nr-textarea { height: auto; min-height: 60px; padding: 8px 12px; resize: vertical; line-height: 22px; }
.slick-nr .nr-select { position: relative; display: inline-flex; flex: none; max-width: 100%; }
.slick-nr .nr-select select {
  appearance: none; max-width: 100%; height: 36px; margin: 0; padding: 0 32px 0 12px;
  border: 1px solid var(--nr-field); border-radius: 8px;
  background: var(--dt_color-base-pry, #fff); color: inherit; font: inherit; font-size: 15px; cursor: pointer;
}
.slick-nr .nr-field > .nr-select, .slick-nr .nr-field > .nr-select select { width: 100%; }
.slick-nr .nr-select::after {
  content: ''; position: absolute; top: 50%; right: 13px; width: 6px; height: 6px; pointer-events: none;
  border: solid var(--nr-muted); border-width: 0 1.5px 1.5px 0; transform: translateY(-70%) rotate(45deg);
}
.slick-nr :is(.nr-select select, .nr-picker-field):is(:focus, :focus-within) {
  outline: none; border-color: var(--nr-focus); box-shadow: 0 0 0 1px var(--nr-focus);
}
.slick-nr .nr-check { display: inline-flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; font-weight: 400; cursor: pointer; }
.slick-nr .nr-check input { margin: 0; }
.slick-nr .nr-link { font-size: 13px; font-weight: 700; color: var(--dt_color-content-hgl-1, #1264a3); cursor: pointer; }
.slick-nr .nr-link:hover { text-decoration: underline; }
.slick-nr .nr-icon {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 28px; height: 28px; border-radius: 6px; color: var(--nr-muted); cursor: pointer;
}
.slick-nr .nr-icon:hover:not(:disabled) { background: var(--nr-hover); color: var(--dt_color-content-pry); }
.slick-nr .nr-icon:disabled { opacity: .3; cursor: default; }

.slick-nr .nr-list { border: 1px solid var(--nr-line); border-radius: 12px; }
.slick-nr .nr-rule + .nr-rule { border-top: 1px solid var(--nr-line); }
.slick-nr .nr-rule[data-target=true] { box-shadow: inset 0 2px 0 var(--nr-focus); }
.slick-nr .nr-rule-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px 10px 6px; }
.slick-nr .nr-rule:first-child .nr-rule-head { border-radius: 11px 11px 0 0; }
.slick-nr .nr-rule:last-child .nr-rule-head:last-child { border-radius: 0 0 11px 11px; }
.slick-nr .nr-rule-head:hover { background: var(--nr-hover); }
.slick-nr .nr-grip { display: inline-flex; color: var(--dt_color-content-ter, #868686); cursor: grab; opacity: 0; }
.slick-nr .nr-switch { flex: none; }
.slick-nr .nr-rule-text { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; text-align: left; cursor: pointer; }
.slick-nr .nr-rule-text > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-nr .nr-rule-name { font-weight: 700; }
.slick-nr .nr-rule-detail { font-size: 13px; line-height: 18px; color: var(--nr-muted); }
.slick-nr .nr-rule[data-off=true] .nr-rule-text { opacity: .55; }
.slick-nr .nr-tools { display: inline-flex; flex: none; opacity: 0; }
.slick-nr .nr-rule-head:is(:hover, :focus-within) :is(.nr-tools, .nr-grip) { opacity: 1; }
.slick-nr .nr-chevron { display: inline-flex; flex: none; color: var(--dt_color-content-ter, #868686); transition: transform .15s; }
.slick-nr .nr-chevron[data-open=true] { transform: rotate(90deg); }
.slick-nr .nr-form { display: flex; flex-direction: column; gap: 18px; padding: 8px 16px 18px 48px; }
.slick-nr--draft .nr-form { padding: 0; }

.slick-nr .nr-conditions { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.slick-nr .nr-nested { flex: 1 1 100%; padding: 2px 0 2px 12px; border-left: 2px solid var(--nr-line); }
.slick-nr .nr-mode { font-size: 13px; color: var(--nr-muted); gap: 8px; }
.slick-nr .nr-mode .nr-select select { height: 28px; font-size: 13px; }
.slick-nr .nr-condition { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px; }
.slick-nr .nr-condition > .nr-icon { margin-top: 4px; }

.slick-nr .nr-picker { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.slick-nr .nr-condition > .nr-picker { flex: 1 1 200px; }
.slick-nr .nr-picker-field {
  display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-height: 36px; padding: 3px 8px;
  box-sizing: border-box; border: 1px solid var(--nr-field); border-radius: 8px; background: var(--dt_color-base-pry, #fff);
}
.slick-nr .nr-picker-field input {
  flex: 1 1 100px; min-width: 80px; height: 28px; margin: 0; padding: 0 4px;
  border: 0; outline: 0; background: transparent; color: inherit; font: inherit; font-size: 15px;
}
.slick-nr .nr-token {
  display: inline-flex; align-items: center; gap: 4px; max-width: 100%; height: 24px; padding: 0 6px 0 8px;
  border-radius: 4px; font-size: 13px; font-weight: 700; cursor: pointer; overflow-wrap: anywhere;
  color: var(--dt_color-content-hgl-1, #1264a3); background: var(--dt_color-base-hgl-1, rgba(29,155,209,.1));
}
.slick-nr .nr-token:hover { text-decoration: line-through; }
.slick-nr .nr-menu {
  display: flex; flex-direction: column; max-height: 220px; overflow: auto; padding: 6px 0;
  border: 1px solid var(--nr-line); border-radius: 8px; background: var(--dt_color-base-pry, #fff);
  box-shadow: 0 4px 12px rgba(0,0,0,.12);
}
.slick-nr .nr-option {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  min-height: 28px; padding: 2px 16px; text-align: left; cursor: pointer; overflow-wrap: anywhere;
}
.slick-nr .nr-option small { font-size: 12px; color: var(--dt_color-content-ter, #868686); }
.slick-nr .nr-option:is(:hover, :focus-visible) { outline: none; background: var(--dt_color-base-inv-hgl-1, #1264a3); color: #fff; }
.slick-nr .nr-option:is(:hover, :focus-visible) small { color: inherit; }
.slick-nr .nr-menu-empty { padding: 4px 16px; font-size: 13px; color: var(--nr-muted); }

.slick-nr .nr-tester { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--nr-line); border-radius: 12px; }
.slick-nr .nr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; align-items: start; }
.slick-nr .nr-more > summary { width: max-content; list-style: none; }
.slick-nr .nr-more > summary::-webkit-details-marker { display: none; }
.slick-nr .nr-more[open] > summary { margin-bottom: 12px; }
.slick-nr .nr-more > .nr-row + .nr-row, .slick-nr .nr-more > .nr-grid + .nr-row { margin-top: 10px; }
.slick-nr .nr-inline-label { min-width: 80px; }
.slick-nr .nr-result {
  display: flex; flex-direction: column; gap: 2px; padding: 12px 16px; border-radius: 8px;
  background: var(--dt_color-surf-pry, rgba(127,127,127,.08)); overflow-wrap: anywhere;
}

.slick-nr .nr-empty {
  display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 28px 16px;
  border: 1px dashed var(--dt_color-otl-sec, rgba(121,124,129,.5)); border-radius: 12px;
  text-align: center; color: var(--nr-muted);
}
.slick-nr .nr-footer { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
.slick-nr .nr-footer > :is(.nr-hint, .nr-grow) { flex: 1 1 auto; }
.slick-nr .nr-warning { color: var(--dt_color-content-warn, #e8912d); }
.slick-nr .nr-status { min-height: 18px; font-size: 13px; line-height: 18px; text-align: right; color: var(--nr-muted); }
.slick-nr .nr-status[data-kind=failed] { color: var(--dt_color-content-imp, #e01e5a); }
`;
