type SetHandler = Electron.Session['setDisplayMediaRequestHandler'];
type Handler = Parameters<SetHandler>[0];

let slacks: Parameters<SetHandler> = [null];
let owner: Handler = null;
let setHandler: SetHandler | null = null;

/** Slack registers its handler once at startup, so remember it for when Slick is done with the session's only slot. */
export function keepDisplayMediaHandler(session: Pick<Electron.Session, 'setDisplayMediaRequestHandler'>) {
  const set = session.setDisplayMediaRequestHandler.bind(session);
  setHandler = set;
  session.setDisplayMediaRequestHandler = (...args) => {
    slacks = args;
    if (!owner) set(...args);
  };
}

export function takeDisplayMedia(handler: NonNullable<Handler>): () => void {
  owner = handler;
  setHandler?.(handler);
  return () => {
    if (owner !== handler) return;
    owner = null;
    setHandler?.(...slacks);
  };
}
