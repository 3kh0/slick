const fg = (alpha = 1) => `rgba(var(--sk_primary_foreground, 29, 28, 29), ${alpha})`;
const bg = 'rgb(var(--sk_primary_background, 255, 255, 255))';
const accent = 'rgb(var(--sk_highlight, 18, 100, 163))';

export const css = `
.slick-focus-button { display: flex; align-items: center; justify-content: center; }
.slick-focus-button--on { background: rgba(255, 255, 255, 0.18); border-radius: 6px; }
.slick-focus-emoji { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; line-height: 1; flex: none; }
.slick-focus-emoji .c-emoji, .slick-focus-emoji img { width: 18px !important; height: 18px !important; }
.slick-focus-emoji--img { width: 20px; height: 20px; object-fit: contain; }

.slick-focus-menu {
  position: fixed; z-index: 10000; min-width: 240px; max-width: 320px; padding: 6px 0;
  background: ${bg}; color: ${fg()}; border-radius: 8px;
  box-shadow: 0 0 0 1px ${fg(0.13)}, 0 4px 12px rgba(0, 0, 0, 0.12);
  font-size: 15px;
}
.slick-focus-menu__header { padding: 4px 16px 6px; font-size: 13px; font-weight: 700; color: ${fg(0.7)}; }
.slick-focus-menu__item {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 16px; border: 0;
  background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.slick-focus-menu__item:hover, .slick-focus-menu__item:focus-visible { background: ${accent}; color: #fff; outline: none; }
.slick-focus-menu__item[aria-checked="true"] .slick-focus-menu__label { font-weight: 700; }
.slick-focus-menu__item[aria-checked="true"]::after { content: '✓'; margin-left: 4px; }
.slick-focus-menu__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-menu kbd { font: inherit; font-size: 12px; opacity: 0.6; }
.slick-focus-menu__separator { height: 1px; margin: 6px 0; background: ${fg(0.13)}; }

.slick-focus-guard__text { margin: 0 0 12px; }
.slick-focus-link { color: ${accent}; cursor: pointer; }
.slick-focus-link:hover { text-decoration: underline; }

.slick-focus-editor {
  display: flex; flex-direction: column; color: var(--dt_color-content-pry); font-size: 15px; line-height: 22px;
}
.slick-focus-editor .c-input_text { margin: 0; }
.slick-focus-editor--flush :is(.slick-focus-tabs, .slick-focus-head, .slick-focus-section, .slick-focus-footer) { padding-left: 0; padding-right: 0; }
.slick-focus-editor--flush .slick-focus-emoji-panel { margin-left: 0; margin-right: 0; }
.slick-focus-desc { font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec); }
.slick-focus-label { font-weight: 700; line-height: 22px; }

.slick-focus-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 20px; }
.slick-focus-empty__title { font-size: 15px; font-weight: 700; }

.slick-focus-tabs {
  display: flex; align-items: stretch; gap: 4px; padding: 0 16px; overflow-x: auto;
  border-bottom: 1px solid var(--dt_color-otl-ter);
}
.slick-focus-tab {
  display: inline-flex; align-items: center; gap: 6px; flex: none; height: 44px; padding: 0 10px; margin-bottom: -1px;
  border: 0; border-bottom: 2px solid transparent; background: none; color: var(--dt_color-content-sec);
  font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
}
.slick-focus-tab:hover { color: var(--dt_color-content-pry); }
.slick-focus-tab[aria-selected="true"] { color: var(--dt_color-content-pry); border-bottom-color: var(--dt_color-otl-hgl-1, #1264a3); }
.slick-focus-tab__name { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-tab--add { font-weight: 400; }
.slick-focus-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dt_color-content-suc, #2bac76); }

.slick-focus-form { display: flex; flex-direction: column; }
.slick-focus-head { display: flex; align-items: center; gap: 12px; padding: 16px; }
.slick-focus-name { flex: 1 1 auto; min-width: 0; }
.slick-focus-onoff { display: flex; align-items: center; gap: 8px; flex: none; font-size: 14px; font-weight: 700; color: var(--dt_color-content-sec); cursor: pointer; }

.slick-focus-section { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-top: 1px solid var(--dt_color-otl-ter); }
.slick-focus-section__title { margin: 0 0 4px; font-size: 15px; font-weight: 900; line-height: 22px; }
.slick-focus-section > .slick-focus-desc { margin-bottom: 4px; }
.slick-focus-row { display: flex; align-items: center; gap: 16px; padding: 8px 0; }
.slick-focus-row__text { flex: 1 1 auto; min-width: 0; }
.slick-focus-row__control { flex: none; max-width: 100%; }
.slick-focus-block { display: flex; flex-direction: column; gap: 8px; padding: 8px 0 0; }
.slick-focus-block > .slick-focus-desc { margin-top: -6px; }
.slick-focus-status { display: flex; align-items: center; gap: 8px; padding: 0 0 8px; }
.slick-focus-footer { display: flex; justify-content: flex-end; padding: 12px 16px 16px; border-top: 1px solid var(--dt_color-otl-ter); }

.slick-focus-search { display: flex; flex-direction: column; gap: 6px; }
.slick-focus-search__field { position: relative; display: flex; align-items: center; }
.slick-focus-search__field > svg, .slick-focus-search__field > .c-icon {
  position: absolute; left: 10px; color: var(--dt_color-content-ter); pointer-events: none;
}
.slick-focus-search__field .c-input_text { width: 100%; padding-left: 32px; }
.slick-focus-results {
  max-height: 264px; overflow-y: auto; padding: 4px 0; border-radius: 8px;
  border: 1px solid var(--dt_color-otl-ter); background: var(--dt_color-base-pry);
}
.slick-focus-result {
  display: flex; align-items: center; gap: 10px; width: 100%; height: 32px; padding: 0 12px; border: 0;
  background: none; color: inherit; font: inherit; font-size: 15px; text-align: left; cursor: pointer;
}
.slick-focus-result[aria-selected="true"] { background: var(--dt_color-base-inv-hgl-1, #1264a3); color: #fff; }
.slick-focus-result[aria-selected="true"] .slick-focus-result__detail,
.slick-focus-result[aria-selected="true"] .slick-focus-kind { color: inherit; }
.slick-focus-result__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-result__detail { flex: none; font-size: 13px; color: var(--dt_color-content-sec); }

.slick-focus-kind { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 20px; height: 20px; color: var(--dt_color-content-sec); }
.slick-focus-avatar { flex: none; border-radius: 4px; overflow: hidden; }
.slick-focus-placeholder {
  padding: 16px; border: 1px dashed var(--dt_color-otl-sec); border-radius: 8px; text-align: center;
  font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec);
}
.slick-focus-rules {
  list-style: none; margin: 0; padding: 0; border: 1px solid var(--dt_color-otl-ter); border-radius: 8px;
  max-height: 400px; overflow-y: auto;
}
.slick-focus-rule { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 8px 6px 12px; }
.slick-focus-rule + .slick-focus-rule { border-top: 1px solid var(--dt_color-otl-ter); }
.slick-focus-rule__text { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.slick-focus-rule__label { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-rule__kind { font-size: 12px; line-height: 16px; color: var(--dt_color-content-sec); }
.slick-focus-icon-button {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px;
  border-radius: 6px; color: var(--dt_color-content-sec); cursor: pointer;
}
.slick-focus-icon-button:hover { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); color: var(--dt_color-content-pry); }

.slick-focus-schedule { display: flex; flex-direction: column; gap: 8px; padding-top: 4px; }
.slick-focus-window {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 8px 8px 12px;
  border: 1px solid var(--dt_color-otl-ter); border-radius: 8px;
}
.slick-focus-days { display: flex; gap: 4px; }
.slick-focus-day {
  width: 28px; height: 28px; padding: 0; border-radius: 50%; border: 1px solid var(--dt_color-otl-sec);
  background: none; color: var(--dt_color-content-sec); font: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
}
.slick-focus-day:hover { border-color: var(--dt_color-otl-pry); color: var(--dt_color-content-pry); }
.slick-focus-day[aria-pressed="true"] { background: var(--dt_color-base-inv-hgl-1, #1264a3); border-color: transparent; color: #fff; }
.slick-focus-times { display: flex; align-items: center; gap: 8px; flex: 1; }
.slick-focus-time { width: 120px; }

.slick-focus-emoji-button {
  display: flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px; border-radius: 8px;
  border: 1px solid var(--dt_color-otl-sec); cursor: pointer;
}
.slick-focus-emoji-button:hover, .slick-focus-emoji-button[aria-expanded="true"] { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); }
.slick-focus-emoji-panel {
  display: flex; flex-direction: column; gap: 8px; margin: 0 16px 16px; padding: 12px; border-radius: 8px;
  border: 1px solid var(--dt_color-otl-ter);
}
.slick-focus-section .slick-focus-emoji-panel { margin: 0 0 8px; }
.slick-focus-emoji-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(36px, 1fr)); gap: 2px; max-height: 216px; overflow-y: auto;
}
.slick-focus-emoji-option { display: flex; align-items: center; justify-content: center; height: 36px; border-radius: 6px; cursor: pointer; }
.slick-focus-emoji-option:hover, .slick-focus-emoji-option:focus-visible { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); outline: none; }
.slick-focus-emoji-option .slick-focus-emoji, .slick-focus-emoji-option .slick-focus-emoji--img { width: 24px; height: 24px; }
`;
