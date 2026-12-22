export const style = `
.slick-bm {
  --line:rgba(var(--sk_primary_foreground),.16);
  --hover:rgba(var(--sk_primary_foreground),.07);
  --link:var(--dt_color-content-pry-link, #1d9bd1);
  color:rgba(var(--sk_primary_foreground),.96);
  background:rgba(var(--sk_primary_foreground),.04);
  border:1px solid var(--line);
  border-radius:10px;
  max-width:620px;
  margin:6px 18px 8px 64px;
  container-type:inline-size;
  font-size:14px;
  font-weight:400;
  line-height:20px;
  white-space:normal;
  overflow-wrap:anywhere;
}
.p-threads_view .slick-bm, .p-threads_flexpane .slick-bm, .c-message_list--compact .slick-bm {margin-left:16px}
.slick-bm button {
  display:inline-flex; align-items:center; justify-content:center; gap:6px;
  background:none; border:0; border-radius:6px; color:inherit; cursor:pointer;
  font:inherit; font-weight:700; padding:4px 8px; min-width:0;
}
.slick-bm button:hover, .slick-bm button[aria-expanded=true] {background:var(--hover)}
.slick-bm button:disabled {opacity:.5; cursor:default}
.slick-bm .bm-header, .slick-bm .bm-row, .slick-bm .bm-actions {display:flex; gap:6px; align-items:center; flex-wrap:wrap}
.slick-bm .bm-header {padding:8px 10px;position:relative;padding-right:40px}
.slick-bm .bm-header svg {width:17px;height:17px;stroke:var(--link);fill:none;stroke-width:1.9;stroke-linecap:round}
.slick-bm .bm-header .bm-clock {stroke:var(--dt_color-content-warning,#d89427)}
.slick-bm .bm-header button[aria-expanded]::after {content:"";width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-1px) rotate(45deg);margin:0 2px;opacity:.7}
.slick-bm .bm-header button[aria-expanded=true]::after {transform:translateY(2px) rotate(225deg)}
.slick-bm .bm-muted {font-size:13px;color:rgba(var(--sk_primary_foreground),.72)}
.slick-bm .bm-header .bm-muted {margin-left:auto;font-size:12px}
.slick-bm .bm-close {position:absolute;right:8px;font-size:20px;font-weight:400}
.slick-bm .bm-section {padding:10px 16px 12px;border-top:1px solid var(--line)}
.slick-bm .bm-scroll {max-height:220px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding-right:6px}
.slick-bm input {width:100%;box-sizing:border-box;color:inherit;font:inherit;background:transparent;border:1px solid var(--line);border-radius:6px;padding:5px 9px;margin:1px 0 8px}
.slick-bm .bm-profile {gap:9px;padding:0;max-width:100%;text-align:left}
.slick-bm .bm-profile:hover {background:none;text-decoration:underline}
.slick-bm .bm-person {padding:5px 0}
.slick-bm .bm-row {column-gap:10px}
.slick-bm .bm-reply {margin-left:35px;white-space:pre-wrap}
.slick-bm .bm-actions:not(:empty) {margin-top:8px}
.slick-bm .bm-button {border:1px solid rgba(var(--sk_primary_foreground),.32);font-size:13px;padding:4px 10px}
.slick-bm .bm-primary {background:#007a5a;border-color:transparent;color:white}
.slick-bm .bm-primary:hover {background:#008763}
.slick-bm .bm-more {margin-left:auto;color:var(--link);font-size:13px}
.slick-bm .bm-add {margin-left:auto;font-size:13px;padding:2px 8px}
@container (width < 500px) {
  .slick-bm .bm-header .bm-muted {display:none}
  .slick-bm .bm-header {padding-left:5px;gap:2px}
  .slick-bm .bm-header button[aria-expanded] {font-size:13px;padding-inline:5px}
  .slick-bm .bm-section {padding-inline:10px}
}
`;
