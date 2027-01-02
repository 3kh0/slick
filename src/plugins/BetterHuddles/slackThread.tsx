import type { ThreadTarget } from './huddleThread.ts';

type ThreadPaneProps = ThreadTarget & { serializationKey: string };
type ChildWindowProviderProps = {
  teamId: string;
  windowRef: WeakRef<Window>;
  windowLabel: string;
  children: React.ReactNode;
};
type WindowContextValue = { windowId?: string; isMainWindow?: boolean };

export type SlackThreadProps = ThreadTarget & { view: Window };

// The outer HOC can report Connect(Component) instead of the inner component name.
export const isThreadPane = (getSource: (value: unknown) => string) => (exp: any) =>
  exp?.$$typeof === Symbol.for('react.forward_ref') &&
  typeof exp.displayName === 'string' &&
  (exp.displayName.includes('WithOriginalLastRead') ||
    exp.displayName.startsWith('withViewContainerContext(withWindow(')) &&
  getSource(exp).includes('displayName="ThreadsFlexpane"');

// What Slack wraps its own pop-outs in: the team's store, window context and drag-and-drop.
export const isChildWindowProvider = (exp: any) =>
  typeof exp === 'function' && exp.displayName === 'ChildWindowProvider';

// Menus, popovers and dialogs render from a per-window modal store; each window mounts its own container.
export const isModalContainer = (exp: any) =>
  (exp?.displayName ?? exp?.type?.displayName) === 'Connect(BaseModalContainer)';

export const isClipboardHandler = (exp: any) =>
  typeof exp === 'function' && (exp.displayName === 'ClipboardHandler' || exp.name === 'ClipboardHandler');

export const isWindowContext = (exp: any) =>
  exp?.$$typeof === Symbol.for('react.context') && exp.displayName === 'WindowContext';

export interface SlackScopeParts {
  Provider: React.ComponentType<ChildWindowProviderProps>;
  Modals: React.ComponentType<{ windowId: string }>;
  Clipboard?: React.ComponentType;
  WindowContext: React.Context<WindowContextValue>;
  teamId: () => string | undefined;
}

export type SlackScopeProps = { view: Window; children: React.ReactNode };

/** Slack's store, window and popovers for its own components rendered in `view` from outside Slack's React tree. */
export function createSlackScope({
  Provider,
  Modals,
  Clipboard,
  WindowContext,
  teamId,
}: SlackScopeParts): React.ComponentType<SlackScopeProps> {
  function WindowChrome() {
    const { windowId, isMainWindow } = React.useContext(WindowContext);
    if (isMainWindow) return null;
    return (
      <>
        {Clipboard ? <Clipboard /> : null}
        {windowId ? <Modals windowId={windowId} /> : null}
      </>
    );
  }

  return function SlackScope({ view, children }) {
    const windowRef = React.useMemo(() => new WeakRef(view), [view]);
    const team = teamId();
    if (!team) throw new Error('Slack has no team loaded');
    return (
      <Provider teamId={team} windowRef={windowRef} windowLabel="huddle-slick">
        {children}
        <WindowChrome />
      </Provider>
    );
  };
}

/** Slack's own thread pane, rendered for `view` from outside Slack's React tree. */
export function createSlackThread({
  Thread,
  ...parts
}: SlackScopeParts & { Thread: React.ComponentType<ThreadPaneProps> }): React.ComponentType<SlackThreadProps> {
  const SlackScope = createSlackScope(parts);
  return function SlackThread({ channelId, threadTs, view }) {
    const key = `slick-huddle-thread-${channelId}-${threadTs}`;
    return (
      <SlackScope view={view}>
        <Thread key={key} channelId={channelId} threadTs={threadTs} serializationKey={key} />
      </SlackScope>
    );
  };
}
