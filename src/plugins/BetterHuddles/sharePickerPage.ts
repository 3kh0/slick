export const pickerPage = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Share your screen</title>
<style>
  * {box-sizing:border-box}
  body {margin:0; height:100vh; display:flex; flex-direction:column; padding:10px; border:1px solid #ffffff30;
    color:#f2f3f5; background:#1b1d21; border-radius:12px; font:14px/1.4 system-ui,sans-serif; user-select:none}
  html {background:transparent}
  button {font:inherit;color:inherit;cursor:pointer;background:none;border:0;border-radius:6px;padding:6px 10px}
  button:hover {background:#ffffff12}
  button:focus-visible {outline:2px solid #4ec9f1}
  nav,footer {display:flex;align-items:center;gap:5px}
  nav {padding-bottom:8px;border-bottom:1px solid #fff2}
  nav button {font-weight:600}
  nav [aria-pressed=true] {color:#62cef1;background:#183949}
  #close {margin-left:auto;line-height:1;font-size:19px;color:#b9bcc1}
  main {color-scheme:dark;flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:max-content;overflow:auto;align-content:start;gap:6px;padding:8px 0}
  main button {min-width:0;padding:5px;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px}
  main button[aria-pressed=true] {background:#183949;box-shadow:inset 0 0 0 2px #4ec9f1;color:#83ddff}
  .preview {display:grid;place-items:center;aspect-ratio:16/9;background:#121317;border-radius:4px;margin-bottom:5px;overflow:hidden;color:#b9bcc1}
  img {width:100%;height:100%;object-fit:contain;min-height:0}
  p {text-align:center;grid-column:1/-1;color:#c4c6cb}
  footer {border-top:1px solid #fff2;padding:10px 3px 2px;gap:12px}
  #hint {flex:1;font-size:12px;color:#c4c6cb}
  #share {font-weight:600;background:#087b58;padding-inline:16px}
  #share:hover {background:#098966}
  #share:disabled {background:#383b40;color:#aaa;cursor:default}
</style>
<nav><button id="windows" aria-pressed="true">Windows</button><button id="displays" aria-pressed="false">Entire screen</button><button id="close" aria-label="Close">×</button></nav>
<main><p role="status">Looking for windows…</p></main>
<footer><span id="hint"></span><button id="share" disabled>Share</button></footer>
<script>
  const find = id => document.getElementById(id);
  const grid = document.querySelector('main');
  const share = find('share');
  let selected = -1;
  let finish;
  window.choice = new Promise(resolve => finish = resolve);
  find('close').onclick = () => finish(-1);
  document.onkeydown = event => { if (event.key === 'Escape') finish(-1) };
  share.onclick = event => { if (event.isTrusted) finish(selected) };
  window.populate = (items, audio, screenFirst, linuxHint) => {
    function show(screen) {
      find('windows').setAttribute('aria-pressed', !screen);
      find('displays').setAttribute('aria-pressed', screen);
      find('hint').textContent = linuxHint || (audio ? (screen ? 'Other apps’ audio only. Slick is excluded.' : 'Includes audio from this app. Slick is excluded.') : 'Video only');
      grid.replaceChildren();
      grid.scrollTop = 0;
      selected = -1;
      share.disabled = true;
      items.forEach((item, index) => {
        if (item.screen !== screen) return;
        const button = document.createElement('button');
        button.setAttribute('aria-pressed', 'false');
        button.title = item.name;
        const preview = document.createElement('span');
        preview.className = 'preview';
        if (item.image) {
          const image = new Image();
          image.alt = '';
          image.draggable = false;
          image.src = item.image;
          preview.append(image);
        } else preview.textContent = 'Preview unavailable';
        button.append(preview, item.name);
        button.onclick = () => {
          grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
          button.setAttribute('aria-pressed', 'true');
          selected = index;
          share.disabled = false;
        };
        grid.append(button);
      });
      if (!grid.childElementCount) {
        const empty = document.createElement('p');
        empty.textContent = screen ? 'No displays found' : 'No windows found';
        grid.append(empty);
      }
    }
    find('windows').onclick = () => show(false);
    find('displays').onclick = () => show(true);
    show(screenFirst);
  };
</script>`;
