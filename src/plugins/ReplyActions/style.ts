export const css = `
.slick-reply-actions {
  --ra-line: var(--dt_color-otl-ter, #8885);
  --ra-paper: var(--dt_color-base-pry, #fff);
  --ra-ink: var(--dt_color-content-pry, inherit);
  --ra-dim: var(--dt_color-content-sec, #747474);
  --ra-highlight: var(--dt_color-content-hgl-1, #1264a3);
  container: reply / inline-size;
  padding: 14px 16px; color: var(--ra-ink); font-size: 14px; line-height: 1.4;
}
.slick-reply-actions {
  & p { margin: 5px 0 0; font-size: 13px; color: var(--ra-dim); }
  & button { border: 0; border-radius: 7px; background: none; color: inherit; cursor: pointer; font: inherit; padding: 0; }
  & button:disabled { opacity: .5; cursor: default; }
  & .ra-header, & .ra-footer, & .ra-move { display: flex; align-items: center; gap: 8px; }
  & .ra-header { margin-bottom: 8px; font-size: 16px; }
  & .ra-header .ra-button { margin-left: auto; }
  & .ra-button, & .ra-icon { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 32px; }
  & .ra-icon { color: var(--ra-dim); width: 28px; }
  & .ra-button { font-size: 14px; padding: 6px 12px; border: 1px solid var(--ra-line); font-weight: 700; }
  & .ra-icon:hover, & .ra-button:not(.ra-primary):hover { background: var(--dt_color-base-sec, #8881); }
  & .ra-primary { background: var(--dt_color-base-inv-hgl-1, #007a5a); color: white; border-color: transparent; }
  & .ra-primary:hover { filter: brightness(1.08); }
  & .ra-rules { margin-top: 12px; border: 1px solid var(--ra-line); border-radius: 10px; }
  & .ra-rules>p { padding: 14px; text-align: center; margin: 0; }
  & .ra-row { display: grid; grid-template-columns: 28px 22px minmax(0,1fr) auto 34px 28px; padding: 12px 8px 12px 2px; gap: 8px; align-items: center; }
  & .ra-row+.ra-row, & section, & .ra-footer { border-top: 1px solid var(--ra-line); }
  & .ra-row[data-over=true] { box-shadow: inset 0 0 0 2px var(--ra-highlight); }
  & .ra-row[data-enabled=false] :is(.ra-num,.ra-desc,.ra-key) { opacity: .55; }
  & .ra-num { display: grid; place-items: center; background: var(--dt_color-base-sec, #8882); border-radius: 50%; height: 22px; font-size: 12px; font-weight: bold; }
  & .ra-grip { cursor: grab; font-size: 19px; }
  & .ra-move { grid-column: 2 / -1; }
  & .ra-desc { display: grid; text-align: left; gap: 4px; overflow-wrap: anywhere; }
  & .ra-desc>span:nth-child(2), & .ra-key { color: var(--ra-dim); font-size: 13px; }
  & kbd { padding: 3px 6px; border-radius: 5px; border: 1px solid var(--ra-line); font: inherit; color: var(--ra-ink); background: var(--dt_color-base-sec, #8881); }
  & .ra-switch { border-radius: 12px; padding: 3px; background: var(--ra-dim); }
  & .ra-switch::after { content: ''; display: block; background: white; width: 14px; height: 14px; border-radius: 50%; }
  & .ra-switch[aria-checked=true] { background: #007a5a; }
  & .ra-switch[aria-checked=true]::after { margin-left: auto; }
  & section { padding: 16px 0; }
  & .ra-grid, & .ra-pair { display: grid; gap: 10px; margin-top: 10px; grid-template-columns: repeat(3,minmax(0,1fr)); }
  & .ra-pair { grid-template-columns: minmax(0,1fr) minmax(0,1.2fr); align-items: center; }
  & .ra-nav { align-items: end; }
  & .ra-field { display: grid; gap: 5px; color: var(--ra-dim); font-size: 13px; margin: 0; min-width: 0; }
  & .ra-channel { margin-top: 10px; }
  & .ra-field :is(select,input,button) { min-width: 0; width: 100%; margin: 0; height: 37px; border-radius: 7px; background: var(--ra-paper); color: var(--ra-ink); padding: 6px; border: 1px solid var(--ra-line); font-size: 14px; }
  & .ra-field select { cursor: pointer; }
  & .ra-check { display: flex; align-items: center; gap: 7px; padding: 10px; cursor: pointer; margin: 0; border-radius: 8px; border: 1px solid var(--ra-line); }
  & .ra-check:has(input:checked), & .ra-field .ra-record { background: color-mix(in srgb, var(--ra-highlight) 7%, transparent); border-color: var(--ra-highlight); }
  & .ra-check input { flex: none; margin: 0; width: 16px; height: 16px; accent-color: var(--ra-highlight); }
  & .ra-footer { justify-content: flex-end; padding-top: 14px; }
  & .ra-delete { margin-right: auto; color: var(--dt_color-content-imp, #e01e5a); font-weight: 600; }
  & .ra-warning { font-size: 13px; color: var(--dt_color-content-imp, #e01e5a); }
  @container reply (max-width: 555px) {
    & .ra-grid, & .ra-pair { grid-template-columns: minmax(0,1fr); }
    & .ra-row { grid-template-columns: 28px 22px minmax(0,1fr) 34px 28px; }
    & .ra-key { grid-column: 3; grid-row: 2; }
    & .ra-desc { grid-column: 3 / -1; }
    & .ra-grip { grid-row: 1 / 3; }
  }
}
`;
