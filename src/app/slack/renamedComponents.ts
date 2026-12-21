// Slack renamed these; plugins keep patching the old name on every build.
export const RENAMED_COMPONENTS: ReadonlyMap<string, string> = new Map([
  ['MenuFromTemplateInner', 'MenuFromTemplate'],
  ['BaseMrkdwnChannelComponent', 'BaseMrkdwnChannel'],
  ['BaseMessageFile', 'MessageFile'],
  ['BaseBroadcastPreamble', 'BroadcastPreamble'],
  ['ContextMenuTriggerWithKeyboardFocus', 'ContextMenuTrigger'],
  ['BaseFavicon', 'Favicon'],
  ['BasePresence', 'Presence'],
]);
