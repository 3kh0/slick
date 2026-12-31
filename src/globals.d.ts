// Build-time constants from esbuild's `define` (scripts/build/*.ts), declared
// once so non-module scripts don't each redeclare them.

declare const __SLICK_VERSION__: string;
declare const __SLICK_BUILD__: number;
declare const __SLICK_THEMES__: string | Record<string, import('./app/theme.ts').ThemeJson>;
declare const __SLICK_CHANGELOG__: import('./shared/changelog.ts').ChangelogRelease[];
declare const __SLICK_LOADER__: 'electron' | 'extension' | 'userscript';

// Desktop dialogs bundle local fonts as data URLs.
declare module '*.woff2' {
  const url: string;
  export default url;
}

declare module '*.ico' {
  const bytes: Uint8Array;
  export default bytes;
}

declare module '*.png' {
  const url: string;
  export default url;
}

declare module '*.svg' {
  const url: string;
  export default url;
}
