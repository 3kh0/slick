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

.slick-focus-editor { display: flex; flex-direction: column; gap: 16px; color: ${fg()}; font-size: 15px; }
.slick-focus-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.slick-focus-tab {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 16px;
  border: 1px solid ${fg(0.2)}; background: none; color: inherit; font: inherit; cursor: pointer;
}
.slick-focus-tab[aria-selected="true"] { border-color: ${accent}; box-shadow: inset 0 0 0 1px ${accent}; font-weight: 700; }
.slick-focus-tab--add { border-style: dashed; }
.slick-focus-badge { font-size: 11px; font-weight: 700; padding: 0 6px; border-radius: 8px; background: ${accent}; color: #fff; }
.slick-focus-form { display: flex; flex-direction: column; gap: 16px; }
.slick-focus-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.slick-focus-row--end { justify-content: flex-end; }
.slick-focus-section { margin: 0; padding: 12px 14px; border: 1px solid ${fg(0.13)}; border-radius: 8px; display: flex; flex-direction: column; gap: 8px; }
.slick-focus-section legend { padding: 0 4px; font-weight: 700; }
.slick-focus-hint { margin: 0; font-size: 13px; color: ${fg(0.7)}; }
.slick-focus-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; margin-top: 4px; }
.slick-focus-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 700; }
.slick-focus-choice, .slick-focus-check { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; }
.slick-focus-choice input, .slick-focus-check input { margin-top: 3px; }

.slick-focus-input, .slick-focus-select {
  box-sizing: border-box; height: 32px; padding: 0 8px; border-radius: 6px; border: 1px solid ${fg(0.3)};
  background: ${bg}; color: inherit; font: inherit; font-size: 14px;
}
.slick-focus-input:focus, .slick-focus-select:focus { outline: none; border-color: ${accent}; box-shadow: 0 0 0 1px ${accent}; }
.slick-focus-name { flex: 1; min-width: 160px; }
.slick-focus-time { width: 110px; }
.slick-focus-search { position: relative; display: flex; flex-direction: column; gap: 4px; }
.slick-focus-search .slick-focus-input { width: 100%; }
.slick-focus-results { max-height: 260px; overflow-y: auto; border: 1px solid ${fg(0.13)}; border-radius: 6px; }
.slick-focus-result {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 10px; border: 0; background: none;
  color: inherit; font: inherit; font-size: 14px; text-align: left; cursor: pointer;
}
.slick-focus-result[aria-selected="true"] { background: ${accent}; color: #fff; }
.slick-focus-result__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-result__detail { font-size: 12px; opacity: 0.7; }
.slick-focus-kind { flex: none; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; opacity: 0.7; min-width: 64px; }
.slick-focus-rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 360px; overflow-y: auto; }
.slick-focus-rule { display: flex; align-items: center; gap: 8px; padding: 2px 0; }
.slick-focus-rule__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-focus-icon-button {
  flex: none; width: 28px; height: 28px; border: 0; border-radius: 6px; background: none; color: inherit;
  font-size: 18px; line-height: 1; cursor: pointer;
}
.slick-focus-icon-button:hover { background: ${fg(0.08)}; }
.slick-focus-button-secondary, .slick-focus-button-danger {
  align-self: flex-start; height: 32px; padding: 0 12px; border-radius: 6px; border: 1px solid ${fg(0.3)};
  background: ${bg}; color: inherit; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
}
.slick-focus-button-secondary:hover { background: ${fg(0.04)}; }
.slick-focus-button-danger { color: rgb(var(--sk_raspberry_red, 224, 30, 90)); border-color: currentColor; }

.slick-focus-schedule { display: flex; flex-direction: column; gap: 8px; }
.slick-focus-window { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.slick-focus-days { display: flex; gap: 2px; }
.slick-focus-day {
  width: 28px; height: 28px; border-radius: 50%; border: 1px solid ${fg(0.3)}; background: none; color: inherit;
  font: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
}
.slick-focus-day[aria-pressed="true"] { background: ${accent}; border-color: ${accent}; color: #fff; }

.slick-focus-emoji-field { position: relative; }
.slick-focus-emoji-button {
  display: flex; align-items: center; justify-content: center; width: 36px; height: 32px; border-radius: 6px;
  border: 1px solid ${fg(0.3)}; background: ${bg}; cursor: pointer;
}
.slick-focus-emoji-popover {
  position: absolute; z-index: 10; top: calc(100% + 4px); left: 0; width: 300px; padding: 8px;
  display: flex; flex-direction: column; gap: 6px; background: ${bg}; border-radius: 8px;
  box-shadow: 0 0 0 1px ${fg(0.13)}, 0 4px 12px rgba(0, 0, 0, 0.12);
}
.slick-focus-emoji-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 2px; max-height: 220px; overflow-y: auto; scrollbar-gutter: stable; }
.slick-focus-emoji-option {
  display: flex; align-items: center; justify-content: center; min-width: 0; height: 32px; padding: 0; border: 0; border-radius: 6px;
  background: none; cursor: pointer;
}
.slick-focus-emoji-option:hover, .slick-focus-emoji-option:focus-visible { background: ${fg(0.08)}; outline: none; }
`;
