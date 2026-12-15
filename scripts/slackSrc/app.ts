import { connectPage, evaluate } from '../lib/cdp.ts';
import { readState } from '../lib/devState.ts';

function findApp(port?: number): { port: number; target?: string } {
  if (port) return { port };
  const state = readState();
  if (!state?.ready || !state.port)
    throw new Error('no ready dev app for this checkout; start one with: bun run desktop:dev -- --detach');
  return { port: state.port, target: state.mainTarget };
}

export async function appPageHtml(port?: number): Promise<string> {
  const app = findApp(port);
  const session = await connectPage(app.port, app.target);
  try {
    return await evaluate<string>(session, 'document.documentElement.outerHTML');
  } finally {
    session.close();
  }
}
