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

.slick-focus-editor { color: var(--dt_color-content-pry); font-size: 15px; line-height: 22px; }
.slick-focus-editor .c-input_text { margin: 0; }
.slick-focus-editor .c-fieldset { margin: 0 0 24px; }
.slick-focus-editor .c-legend { margin-bottom: 4px; }
.slick-focus-editor .c-radiogroup { margin: 0; }
.slick-focus-editor .c-radiogroup .c-label, .slick-focus-editor .c-fieldset > .c-label { margin: 8px 0 0; }
.slick-focus-intro { margin: 0 0 20px; color: var(--dt_color-content-pry); }
.slick-focus-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  min-height: 360px; padding: 40px 24px; text-align: center;
}
.slick-focus-empty__title { font-size: 18px; font-weight: 900; line-height: 24px; }
.slick-focus-empty__text { max-width: 420px; margin: 0 0 12px; color: var(--dt_color-content-sec); }
.slick-focus-hint { margin: 0 0 12px; }
.slick-focus-divider { height: 1px; margin: 0 0 20px; background: var(--dt_color-otl-ter); }
.slick-focus-actions { margin-top: 16px; }
.slick-focus-manage { display: flex; align-items: center; gap: 16px; padding: 14px 16px; }
.slick-focus-manage__text { flex: 1 1 auto; min-width: 0; }
.slick-focus-manage__label { font-size: 15px; font-weight: 700; line-height: 22px; }
.slick-focus-manage__description { font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec); }

.slick-focus-list {
  list-style: none; margin: 8px 0 0; padding: 0; overflow: hidden;
  border: 1px solid var(--dt_color-otl-ter); border-radius: 12px;
}
.slick-focus-list__item { display: flex; align-items: center; gap: 12px; padding-right: 16px; }
.slick-focus-list__item + .slick-focus-list__item { border-top: 1px solid var(--dt_color-otl-ter); }
.slick-focus-list__item:hover { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); }
.slick-focus-list__main {
  display: flex; align-items: center; gap: 14px; flex: 1 1 auto; min-width: 0; padding: 12px 0 12px 16px;
  color: inherit; text-align: left; cursor: pointer;
}
.slick-focus-list__item:not(:has(.c-switch)) .slick-focus-list__main { padding-right: 0; }
.slick-focus-list__text { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
.slick-focus-list__name { display: flex; align-items: center; gap: 8px; font-size: 15px; line-height: 22px; font-weight: 700; }
.slick-focus-list__name strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-list__summary { font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec); }
.slick-focus-list__chevron { display: inline-flex; flex: none; color: var(--dt_color-content-ter); }
.slick-focus-list__item:not(:has(.c-switch)) .slick-focus-list__chevron { margin-right: 0; }
.slick-focus-badge {
  display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 9999px; flex: none;
  font-size: 11px; font-weight: 700; color: var(--dt_color-content-suc, #007a5a);
  background: var(--dt_color-base-suc, rgba(0, 122, 90, 0.12));
}
.slick-focus-tile {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px;
  border-radius: 8px; background: var(--dt_color-surf-pry, rgba(127, 127, 127, 0.12));
}
.slick-focus-tile .slick-focus-emoji, .slick-focus-tile .slick-focus-emoji .c-emoji, .slick-focus-tile .slick-focus-emoji img {
  width: 22px !important; height: 22px !important;
}

.slick-focus-back {
  display: inline-flex; align-items: center; gap: 6px; margin-bottom: 16px; font-weight: 700;
  color: var(--dt_color-content-hgl-1, #1264a3); cursor: pointer;
}
.slick-focus-back:hover { text-decoration: underline; }
.slick-focus-head { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.slick-focus-name { flex: 1 1 auto; min-width: 0; font-weight: 700; }
.slick-focus-onoff {
  display: flex; align-items: center; gap: 8px; flex: none; min-width: 64px; font-weight: 700; cursor: pointer;
}
.slick-focus-head + .slick-focus-emoji-panel { margin-top: -8px; margin-bottom: 20px; }

.slick-focus-fields { display: grid; grid-template-columns: max-content max-content; align-items: center; gap: 12px 16px; }
.slick-focus-field-label { font-weight: 700; }
.slick-focus-status { display: flex; align-items: center; gap: 8px; margin: 8px 0 12px 25px; max-width: 480px; }
.slick-focus-status .c-input_text { flex: 1 1 auto; min-width: 0; }
.slick-focus-status + .slick-focus-emoji-panel { margin: 0 0 12px 25px; }
.slick-focus-delete { margin-bottom: 8px; }

.slick-focus-search { position: relative; }
.slick-focus-search__field { width: 100%; }
.slick-focus-search__field .c-input_text { width: 100%; }
.slick-focus-results {
  position: absolute; z-index: 10; top: calc(100% + 4px); left: 0; right: 0; max-height: 296px; overflow-y: auto;
  padding: 8px 0; border-radius: 8px; background: var(--dt_color-base-pry, #fff);
  box-shadow: 0 0 0 1px var(--dt_color-otl-ter), 0 4px 12px rgba(0, 0, 0, 0.16);
}
.slick-focus-result {
  display: flex; align-items: center; gap: 10px; height: 32px; padding: 0 16px; font-size: 15px; cursor: pointer;
}
.slick-focus-result[aria-selected="true"] { background: var(--dt_color-base-inv-hgl-1, #1264a3); color: #fff; }
.slick-focus-result[aria-selected="true"] :is(.slick-focus-result__detail, .slick-focus-kind) { color: inherit; }
.slick-focus-result--empty { color: var(--dt_color-content-sec); cursor: default; }
.slick-focus-result__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-result__detail { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--dt_color-content-sec); }

.slick-focus-kind { display: inline-flex; align-items: center; justify-content: center; flex: none; color: var(--dt_color-content-sec); }
.slick-focus-kind--tile { border-radius: 8px; background: var(--dt_color-surf-pry, rgba(127, 127, 127, 0.12)); color: var(--dt_color-content-pry); }
.slick-focus-avatar { flex: none; }
.slick-focus-none { margin-top: 12px; font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec); }
.slick-focus-entities { list-style: none; margin: 12px 0 0; padding: 0; }
.slick-focus-entity { display: flex; align-items: center; gap: 12px; padding: 8px 0; }
.slick-focus-entity__text { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
.slick-focus-entity__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-entity__sub { font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec); }
.slick-focus-remove { flex: none; }

.slick-focus-schedule { display: flex; flex-direction: column; gap: 12px; }
.slick-focus-window { display: flex; flex-direction: column; gap: 8px; }
.slick-focus-window__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.slick-focus-window__word { color: var(--dt_color-content-sec); }
.slick-focus-window__row .slick-focus-remove { margin-left: 8px; }
.slick-focus-days { display: flex; flex-wrap: wrap; gap: 4px 20px; }
.slick-focus-days .c-label { margin: 0; }

.slick-focus-emoji-button {
  display: flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px; border-radius: 8px;
  border: 1px solid var(--dt_color-otl-sec); cursor: pointer;
}
.slick-focus-emoji-button:hover, .slick-focus-emoji-button[aria-expanded="true"] { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); }
.slick-focus-emoji-panel {
  display: flex; flex-direction: column; gap: 8px; max-width: 480px; padding: 12px; border-radius: 8px;
  border: 1px solid var(--dt_color-otl-ter); box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}
.slick-focus-emoji-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(36px, 1fr)); gap: 2px; max-height: 216px; overflow-y: auto;
}
.slick-focus-emoji-option { display: flex; align-items: center; justify-content: center; height: 36px; border-radius: 6px; cursor: pointer; }
.slick-focus-emoji-option:hover, .slick-focus-emoji-option:focus-visible { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); outline: none; }
.slick-focus-emoji-option .slick-focus-emoji, .slick-focus-emoji-option .slick-focus-emoji--img { width: 24px; height: 24px; }
`;
