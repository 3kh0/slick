import { connectPage, evaluate } from '../lib/cdp.ts';
import { readState } from '../lib/devState.ts';

function appPort(port?: number): number {
  if (port) return port;
  const state = readState();
  if (!state?.ready)
    throw new Error('no ready dev app for this checkout; start one with: bun run desktop:dev -- --detach');
  return state.port;
}

export async function appPageHtml(port?: number): Promise<string> {
  const session = await connectPage(appPort(port));
  try {
    return await evaluate<string>(session, 'document.documentElement.outerHTML');
  } finally {
    session.close();
  }
}
