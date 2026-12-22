import { useHuddleUi } from './context.ts';

// Slack's hover card crashes outside its store, so only links inside InSlackScope get it.
let inScope: React.Context<boolean> | undefined;
const InScope = () => (inScope ??= React.createContext(false));

export function ProfileLink({
  userId,
  className = '',
  label,
  children,
}: {
  userId: string;
  className?: string;
  label?: string;
  children: React.ReactNode;
}) {
  const { showProfile, getProfileHover } = useHuddleUi();
  const hover = React.useContext(InScope()) ? getProfileHover() : null;
  const link = (
    <button
      type="button"
      className={`sbh-profile-link ${className}`}
      aria-label={label}
      onClick={() => showProfile(userId)}
    >
      {children}
    </button>
  );
  return hover ? <hover.Trigger memberId={userId}>{link}</hover.Trigger> : link;
}

export function InSlackScope({ children }: { children: React.ReactNode }) {
  const { getProfileHover, document: uiDocument } = useHuddleUi();
  const Scope = getProfileHover()?.Scope;
  if (!Scope) return <>{children}</>;
  const Provider = InScope().Provider;
  return (
    <Scope view={uiDocument.defaultView!}>
      <Provider value>{children}</Provider>
    </Scope>
  );
}
