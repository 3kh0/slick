const fg = (alpha = 1) => `rgba(var(--sk_primary_foreground, 29, 28, 29), ${alpha})`;
const bg = 'rgb(var(--sk_primary_background, 255, 255, 255))';
const accent = 'rgb(var(--sk_highlight, 18, 100, 163))';

export const css = `
.slick-focus-button { display: flex; align-items: center; justify-content: center; }
.slick-focus-trigger { display: flex; }
.slick-focus-trigger .slick-focus-emoji .c-emoji, .slick-focus-trigger .slick-focus-emoji img { width: 20px !important; height: 20px !important; }
.slick-focus-button--on { background: rgba(255, 255, 255, 0.18); border-radius: 6px; }
.slick-focus-emoji { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; line-height: 1; flex: none; }
.slick-focus-emoji .c-emoji, .slick-focus-emoji img { width: 18px !important; height: 18px !important; }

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

.slick-focus-blocked {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  flex: 1 1 auto; height: 100%; min-height: 0; padding: 40px 24px; text-align: center;
  background: var(--dt_color-base-pry); color: var(--dt_color-content-pry);
}
.slick-focus-blocked__emoji .slick-focus-emoji, .slick-focus-blocked__emoji { width: 64px; height: 64px; }
.slick-focus-blocked__emoji .c-emoji, .slick-focus-blocked__emoji img { width: 56px !important; height: 56px !important; }
.slick-focus-blocked__title { margin: 8px 0 0; font-size: 22px; font-weight: 900; line-height: 30px; }
.slick-focus-blocked__text { max-width: 420px; margin: 0 0 12px; font-size: 15px; line-height: 22px; color: var(--dt_color-content-sec); }
.slick-focus-blocked__actions { display: flex; gap: 12px; margin-bottom: 8px; }
.slick-focus-link { color: ${accent}; cursor: pointer; }
.slick-focus-link:hover { text-decoration: underline; }

.slick-focus-editor { color: var(--dt_color-content-pry); font-size: 15px; line-height: 22px; }
.slick-focus-editor .c-input_text { margin: 0; }
.slick-focus-editor button .slick-focus-emoji { pointer-events: none; }
.slick-focus-editor .c-fieldset { margin: 0 0 24px; }
.slick-focus-editor .c-legend { margin-bottom: 4px; }
.slick-focus-editor .c-radiogroup { margin: 0; }
.slick-focus-editor .c-radiogroup .c-label, .slick-focus-editor .c-fieldset > .c-label { margin: 8px 0 0; }
.slick-focus-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  min-height: 360px; padding: 40px 24px; text-align: center;
}
.slick-focus-empty__title { font-size: 18px; font-weight: 900; line-height: 24px; }
.slick-focus-empty__text { max-width: 420px; margin: 0 0 12px; color: var(--dt_color-content-sec); }
.slick-focus-hint { margin: 0 0 12px; }
.slick-focus-divider { height: 1px; margin: 0 0 20px; background: var(--dt_color-otl-ter); }
.slick-focus-manage { display: flex; align-items: center; gap: 16px; padding: 14px 16px; }
.slick-focus-manage__text { flex: 1 1 auto; min-width: 0; }
.slick-focus-manage__label { font-size: 15px; font-weight: 700; line-height: 22px; }
.slick-focus-manage__description { font-size: 13px; line-height: 18px; color: var(--dt_color-content-sec); }

.slick-focus-badge {
  display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 9999px; flex: none;
  font-size: 11px; font-weight: 700; color: var(--dt_color-content-suc, #007a5a);
  background: var(--dt_color-base-suc, rgba(0, 122, 90, 0.12));
}

.slick-focus-editor { container-type: inline-size; }
.slick-focus-split { display: flex; align-items: flex-start; gap: 28px; }
.slick-focus-sidebar { position: sticky; top: 0; display: flex; flex-direction: column; gap: 2px; flex: 0 0 200px; min-width: 0; }
.slick-focus-sidebar__title { margin: 0 0 6px; font-weight: 700; }
.slick-focus-sidebar__list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.slick-focus-sidebar__item {
  display: flex; align-items: center; gap: 8px; width: 100%; height: 32px; padding: 0 8px; border-radius: 6px;
  color: var(--dt_color-content-pry); text-align: left; cursor: pointer;
}
.slick-focus-sidebar__item:hover { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); }
.slick-focus-sidebar__item[aria-current="true"] { background: var(--dt_color-surf-pry, rgba(127, 127, 127, 0.12)); font-weight: 700; }
.slick-focus-sidebar__name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-sidebar__add { color: var(--dt_color-content-sec); }
.slick-focus-sidebar__plus {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 20px; height: 20px;
  border-radius: 4px; background: var(--dt_color-surf-pry, rgba(127, 127, 127, 0.12));
}
.slick-focus-sidebar__hint { margin: 12px 0 0; padding: 0 8px; }
.slick-focus-pane { flex: 1 1 auto; min-width: 0; padding-left: 28px; border-left: 1px solid var(--dt_color-otl-ter); }
@container (max-width: 640px) {
  .slick-focus-split { flex-direction: column; align-items: stretch; }
  .slick-focus-sidebar { position: static; flex-basis: auto; }
  .slick-focus-pane { padding: 20px 0 0; border-left: 0; border-top: 1px solid var(--dt_color-otl-ter); }
}

.slick-focus-head { display: flex; align-items: center; gap: 12px; }
.slick-focus-summary { margin: 8px 0 20px 48px; }
.slick-focus-name { flex: 1 1 auto; min-width: 0; font-weight: 700; }
.slick-focus-onoff {
  display: flex; align-items: center; gap: 8px; flex: none; min-width: 64px; font-weight: 700; cursor: pointer;
}

.slick-focus-fields { display: grid; grid-template-columns: max-content max-content; align-items: center; gap: 12px 16px; }
.slick-focus-field-label { font-weight: 700; }
.slick-focus-status { display: flex; align-items: center; gap: 8px; margin: 8px 0 12px 25px; max-width: 480px; }
.slick-focus-status .c-input_text { flex: 1 1 auto; min-width: 0; }
.slick-focus-delete { margin-bottom: 8px; }
.slick-focus-pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px 20px; }
.slick-focus-editor .slick-focus-pages .c-label { margin: 0; }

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
.slick-focus-emoji-button:hover:not(:disabled) { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.08)); }
`;
