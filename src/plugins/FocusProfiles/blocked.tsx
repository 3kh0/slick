import type { ElementsAPI } from '../../app/api/elements.ts';
import type { Profile } from './rules.ts';
import { Emoji } from './switcher.tsx';

export function Blocked({
  title,
  profile,
  elements,
  reveal,
  turnOff,
}: {
  title: string;
  profile: Profile;
  elements: ElementsAPI;
  reveal(): void;
  turnOff(): void;
}) {
  const { Button } = elements;
  return (
    <div className="slick-focus-blocked" role="region" aria-label={`${title} is hidden`}>
      <div className="slick-focus-blocked__emoji" aria-hidden="true">
        <Emoji elements={elements} name={profile.emoji} size="xlarge" />
      </div>
      <h2 className="slick-focus-blocked__title">{title} is hidden</h2>
      <p className="slick-focus-blocked__text">
        Your {profile.name} focus profile hides this. You can still open it until the profile turns off.
      </p>
      <div className="slick-focus-blocked__actions">
        <Button type="outline" size="medium" onClick={() => history.back()}>
          Go back
        </Button>
        <Button type="primary" size="medium" onClick={reveal}>
          Open anyway
        </Button>
      </div>
      <button type="button" className="c-button-unstyled slick-focus-link" onClick={turnOff}>
        Turn off {profile.name}
      </button>
    </div>
  );
}
