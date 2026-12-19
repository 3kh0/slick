import { avatarHue, avatarInitials } from './callText.ts';

export function PersonAvatar({ userId, name, photo }: { userId: string; name: string; photo: string }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <span
      className="sbh-person-avatar"
      style={{ backgroundColor: `hsl(${avatarHue(userId)} 35% 35%)` }}
      aria-hidden="true"
    >
      {avatarInitials(name)}
      {photo && !failed && <img src={photo} alt="" onError={() => setFailed(true)} />}
    </span>
  );
}
