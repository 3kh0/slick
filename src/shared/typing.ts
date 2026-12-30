import type { SlickAPI } from './Plugin.ts';

export type NameOf = (state: unknown, member: unknown) => string;
export type I18nClass = new (namespace: string) => { t: (text: string, values?: Record<string, unknown>) => string };

const named = (name: string) => (exp: any) => typeof exp === 'function' && (exp.displayName || exp.name) === name;

function discover(waitForExport: SlickAPI['waitForExport']) {
  return {
    nameOf: waitForExport<NameOf>(named('getPrefCompliantMemberName')),
    i18n: waitForExport<I18nClass>(named('I18n')),
  };
}

let shared: ReturnType<typeof discover> | undefined;

export function typingExports(waitForExport: SlickAPI['waitForExport']) {
  return (shared ??= discover(waitForExport));
}
