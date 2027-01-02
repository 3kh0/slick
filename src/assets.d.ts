declare module 'slick:plugins' {
  const plugins: Record<string, import('./shared/Plugin.ts').SlickPluginConstructor>;
  export default plugins;
}

declare module 'slick:early' {
  const code: string;
  export default code;
}

declare module 'slick:background-plugins' {
  const plugins: import('./extension/mainHost.ts').BackgroundPlugin[];
  export default plugins;
}

declare module 'slick:builtin-themes' {
  const json: string;
  export default json;
}

declare module 'slick:monaco-workers' {
  export const cssWorker: string;
  export const editorWorker: string;
}

declare module 'slick:monaco-source' {
  export const inlineSource: string;
  export const expectedHash: string;
}

declare module 'slick:options-data' {
  export const plugins: { id: string; name: string; description: string }[];
  export const themes: { id: string; name: string; background: string | null; accent: string | null }[];
  export const version: string;
}

// Asset imports are inlined as data URIs by scripts/build/app.ts.
declare module '*.gif' {
  const url: string;
  export default url;
}

declare module '*.webp' {
  const url: string;
  export default url;
}

declare module '*.txt' {
  const text: string;
  export default text;
}
