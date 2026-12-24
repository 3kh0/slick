// Slack renamed these; plugins keep patching the old name on every build.
export const RENAMED_COMPONENTS: ReadonlyMap<string, string> = new Map([
  ['MenuFromTemplateInner', 'MenuFromTemplate'],
  ['BaseMrkdwnChannelComponent', 'BaseMrkdwnChannel'],
  ['BaseMessageFile', 'MessageFile'],
  ['BaseBroadcastPreamble', 'BroadcastPreamble'],
  ['ContextMenuTriggerWithKeyboardFocus', 'ContextMenuTrigger'],
  ['BaseFavicon', 'Favicon'],
  ['BasePresence', 'Presence'],
  ['BaseEmojiMenuTrigger', 'EmojiMenuTrigger'],
]);

export const CONNECTED = /^Connect\((.*)\)$/;

export function stableComponentName(name: string): string {
  const inner = CONNECTED.exec(name)?.[1];
  if (inner === undefined) return RENAMED_COMPONENTS.get(name) ?? name;
  const old = RENAMED_COMPONENTS.get(inner);
  return old ? `Connect(${old})` : name;
}
