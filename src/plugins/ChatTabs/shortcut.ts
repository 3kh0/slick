export function isCloseTabInput(
  input: Pick<Electron.Input, 'type' | 'key' | 'meta' | 'control' | 'alt' | 'shift'>,
  platform = process.platform,
): boolean {
  return (
    input.type === 'keyDown' &&
    input.key.toLowerCase() === 'w' &&
    !input.alt &&
    !input.shift &&
    (platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta)
  );
}
export function textFieldHasContent(field: Element): boolean {
  if ('value' in field) return !!String(field.value).trim();
  return !!field.textContent?.trim() || !!field.querySelector('img, video, audio, iframe, object, embed');
}
export function tabSwitchDefaults(direction: 1 | -1, arrows: 'alt-shift' | 'meta-alt' | 'off'): string[] {
  const tab = direction === 1 ? 'Ctrl+Tab' : 'Ctrl+Shift+Tab';
  if (arrows === 'off') return [tab];
  const arrow = direction === 1 ? 'ArrowRight' : 'ArrowLeft';
  return [tab, arrows === 'meta-alt' ? `Alt+Meta+${arrow}` : `Alt+Shift+${arrow}`];
}
export function sidebarTabClick(
  input: Pick<MouseEvent, 'button' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>,
  mac: boolean,
): 'background' | 'foreground' | undefined {
  if (input.altKey) return;
  const command = mac ? input.metaKey && !input.ctrlKey : input.ctrlKey && !input.metaKey;
  if (input.button !== 1 && !(input.button === 0 && command)) return;
  return input.shiftKey ? 'foreground' : 'background';
}
