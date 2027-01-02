export const styles = `
.slick-cms {
  flex: none;
  margin: 6px 10px 10px;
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
.slick-cms-bar button, .slick-cms-popup button {
  display: flex; align-items: center; gap: 6px;
  padding: 6px; min-height: 30px; border-radius: 7px;
  border: 0; background: transparent; color: inherit;
  font: inherit; cursor: pointer;
}
.slick-cms-bar .slick-cms-count {font-weight: 700; margin-right:auto}
.slick-cms-bar button:hover,.slick-cms-popup button:hover { background: var(--dt_color-base-sec, #8882) }
.slick-cms-bar button[aria-label="Leave…"]:hover {color:var(--dt_color-content-danger, #b52941)}
.slick-cms-popup {
  position:fixed; inset:auto; margin:0; width:238px; max-width:95vw;
  max-height:min(420px,65vh); overflow:auto; padding:6px;
}
.slick-cms-popup button {width:100%; text-align:left; gap:10px; padding:6px 10px; overflow-wrap:anywhere}
.slick-cms-popup strong,.slick-cms-popup small,.slick-cms-popup label {display:block; padding:6px 10px}
.slick-cms-popup small,.slick-cms-popup label {font-size:13px; line-height:18px; color:var(--dt_color-content-sec)}
.slick-cms-popup label {cursor:pointer}
.slick-cms-popup .slick-cms-mute {border-top:1px solid var(--dt_color-otl-ter,#8884); border-radius:0; margin-top:4px}
.slick-cms-popup input {vertical-align:middle; margin:0 5px 0 0}
.slick-cms-drop {outline:2px solid currentColor;outline-offset:-2px;border-radius:6px}
.slick-cms-confirm ul {max-height:42vh; overflow:auto; margin:8px 0; list-style:none}
.slick-cms-confirm li {padding:4px;overflow-wrap:anywhere}
.slick-cms-confirm li strong {font-size:12px; margin-left:6px}
.slick-cms-error {font-size:13px; padding:4px}
@container (width < 290px) { .slick-cms-count span {display:none} }
@container (width < 230px) { .slick-cms-tools {display:none} .slick-cms-count span {display:inline} }
`;
