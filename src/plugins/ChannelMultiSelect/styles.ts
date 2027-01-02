export const styles = (alwaysShowCheckboxes: boolean) => `
.slick-cms-check {
  position: absolute; inset-block: 0; left: 0; width: 32px; padding: 0 0 0 6px;
  display: grid; place-items: center; opacity: ${alwaysShowCheckboxes ? '.65' : '0'}; border: none;
  background: transparent; color: inherit; cursor: pointer;
}
.p-channel_sidebar--compact .slick-cms-check { width: 24px; padding-left: 4px }
.slick-cms-check::before {
  content: ''; width: 15px; height: 15px; box-sizing: border-box;
  border: 1.5px solid currentColor; border-radius: 4px; grid-area: 1 / 1;
}
.slick-cms-check[aria-checked=true]::after {
  content: ''; width: 5px; height: 9px; border: solid currentColor;
  border-width: 0 2px 2px 0; transform: translateY(-1px) rotate(45deg); grid-area: 1 / 1;
}
.slick-cms-selecting .slick-cms-check, :where(.p-channel_sidebar__channel:hover) + .slick-cms-check { opacity: .65 }
.p-channel_sidebar__channel--selected + .slick-cms-check { color: var(--dt_color-theme-content-hgl-1, inherit) }
.slick-cms-check:is(:hover,:focus,[aria-checked=true]) { opacity: 1 }
.p-channel_sidebar__channel:has(+ .slick-cms-check[aria-checked=true]) {
  box-shadow: inset 0 0 0 30px color-mix(in srgb,currentColor 13%,transparent);
}
.slick-cms-selecting .p-channel_sidebar__list .c-scrollbar__child::after { content: ''; display: block; height: 64px }
.slick-cms {
  position: absolute;
  inset: auto 10px 10px;
  z-index: 5;
  container-type: inline-size;
}
.slick-cms-bar, .slick-cms-popup {
  background: var(--dt_color-base-pry, #fff);
  color: var(--dt_color-content-pry, #1d1c1d);
  border: 1px solid var(--dt_color-otl-ter, #8885);
  border-radius: 12px;
  box-shadow: 0 3px 12px #0002;
  font-size: 14px;
}
.slick-cms-bar, .slick-cms-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.slick-cms-bar {padding: 5px; min-height: 40px}
.slick-cms-bar button, .slick-cms-popup:where(:not(.slick-cms-notify)) button {
  display: flex; align-items: center; gap: 6px;
  padding: 6px; min-height: 30px; border-radius: 7px;
  border: 0; background: transparent; color: inherit;
  font: inherit; cursor: pointer;
}
.slick-cms-bar .slick-cms-actions {display:none}
.slick-cms-bar .slick-cms-count {font-weight: 700; margin-right:auto}
.slick-cms-bar button:hover,.slick-cms-popup:where(:not(.slick-cms-notify)) button:hover { background: var(--dt_color-base-sec, #8882) }
.slick-cms-bar button[aria-label="Leave…"]:hover {color:var(--dt_color-content-danger, #b52941)}
.slick-cms-popup {
  position:fixed; inset:auto; margin:0; width:238px; max-width:95vw;
  max-height:min(420px,65vh); overflow:auto; padding:6px;
}
.slick-cms-popup:where(:not(.slick-cms-notify)) button {width:100%; text-align:left; gap:10px; padding:6px 10px; overflow-wrap:anywhere}
.slick-cms-list {margin:0; padding:0; list-style:none}
.slick-cms-list li {display:flex; align-items:center; gap:8px; padding-left:10px; margin:0}
.slick-cms-list li > span {flex:1; min-width:0; overflow-wrap:anywhere}
.slick-cms-list button {width:auto; padding:7px; color:var(--dt_color-content-sec)}
.slick-cms-popup strong,.slick-cms-popup small {display:block; padding:6px 10px}
.slick-cms-popup small {font-size:13px; line-height:18px; color:var(--dt_color-content-sec)}
.slick-cms-popup.slick-cms-notify, .slick-cms-temporary {
  width: 260px; max-width: 96vw; padding: 8px 0; overflow: visible;
  background: var(--dt_color-ctr-pry); color: var(--dt_color-content-pry);
  border-radius: var(--sk6-menu-radius, 6px); border: 0;
  box-shadow: 0 0 0 1px var(--dt_color-otl-ter,#8885), 0 6px 16px #0002;
}
.slick-cms-temporary {position:fixed; width:220px; z-index:1}
.slick-cms-notify .c-menu_item__button {position:relative; gap:10px}
.slick-cms-notify .c-menu_item__button[aria-pressed=true] {color:var(--dt_color-content-hgl-1)}
.slick-cms-notify .c-menu_item__button:is(:hover,:focus-visible,[aria-expanded=true]) {
  color: var(--dt_color-content-inv-pry); background: var(--dt_color-base-inv-hgl-1);
}
.slick-cms-tick {position:absolute; left:4px; display:flex}
.slick-cms-chevron {margin-left:auto; width:7px; height:7px; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:rotate(-45deg)}
.slick-cms-drop {outline:2px solid currentColor;outline-offset:-2px;border-radius:6px}
.slick-cms-confirm ul {max-height:42vh; overflow:auto; margin:8px 0; list-style:none}
.slick-cms-confirm li {padding:4px;overflow-wrap:anywhere}
.slick-cms-confirm li strong {font-size:12px; margin-left:6px}
.slick-cms-error {font-size:13px; padding:4px 10px; background:var(--dt_color-base-pry,#fff); color:var(--dt_color-content-pry,#1d1c1d); border-radius:8px}
@container (width < 290px) { .slick-cms-count span {display:none} }
@container (width < 230px) { .slick-cms-tools {display:none} .slick-cms-bar .slick-cms-actions {display:flex} }
`;
