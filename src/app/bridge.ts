// The SlickBridge surface the preload exposes, typed without Electron imports.

import type { UpdateCheck, UpdateStatus } from './updateStatus.ts';
import type { BlobStore } from './api/storage.ts';

export type PluginChannel = {
  call<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
  on(event: string, cb: (payload: unknown) => void): () => void;
};

export type DesktopDiagnostics = {
  platform: string;
  osVersion: string;
  osRelease: string;
  arch: string;
  slackVersion: string;
  slackElectron: string;
  installKind: string;
  electron: string;
  accountLog: string[];
};

export interface SlickBridge {
  loader: 'electron' | 'extension' | 'userscript';
  loaderVersion: string;
  bridgeVersion: number;
  safeMode: boolean;
  paths: Record<string, string>;

  /** Fresh settings captured by the loader before Slack starts; absent when unavailable. */
  readonly initialSettings?: string;
  readSettings(): Promise<string>;
  writeSettings(text: string): Promise<boolean>;
  /** Optional atomic update. False means the expected text is stale; reread and retry. */
  compareAndSwapSettings?(expected: string, text: string): Promise<boolean>;
  onSettingsChange(cb: (text: string) => void): () => void;
  onOpenSettings?(cb: () => void): () => void;

  readUserCss(): Promise<string>;
  writeUserCss(css: string): Promise<boolean>;
  onUserCssChange(cb: (css: string) => void): () => void;

  openFile(title: string, accept?: string, owner?: { plugin: string; setting: string }): Promise<string>;
  openCssEditor(): Promise<boolean>;

  getUpdateStatus?(): Promise<UpdateStatus>;
  activateUpdate?(): Promise<void>;
  checkForUpdates?(): Promise<UpdateCheck>;
  onUpdateStatus?(cb: (status: UpdateStatus) => void): () => void;
  getDiagnostics?(): Promise<DesktopDiagnostics>;

  onHotUpdate?(cb: (url: string) => void): () => void;
  evaluateUserPlugin?(code: string): Promise<void>;

  blobStore(namespace: string): BlobStore;
  plugin(id: string): PluginChannel;

  fetch(url: string, init?: RequestInit): Promise<{ status: number; body: string }>;

  /** Electron: rewrite each payload Slack sends to `desktop.notice.notify`; return null to drop it. */
  onNotify?(rewrite: (options: Record<string, unknown>) => Record<string, unknown> | null): () => void;
}

// The preload global is a one-shot claim (contextBridge makes it
// non-configurable), so it is claimed at module evaluation, before Slack's
// bundle runs. Null means something claimed first: we are not running first.
const capturedBridge = (() => {
  const claim = (globalThis as any).SlickBridge?.claim;
  if (typeof claim !== 'function') return null;
  const bridge = claim();
  if (!bridge) console.error('[slick] the bridge was already claimed; Slick did not run first');
  return bridge;
})();

export function getBridge(): SlickBridge | null {
  const bridge = capturedBridge;
  if (!bridge?.loader || typeof bridge.bridgeVersion !== 'number') return null;
  return bridge as SlickBridge;
}
