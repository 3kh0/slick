import type { SlackChannel, SlackMember } from '$slick';
import type { CallState } from '../huddleCall.ts';
import type { CallAttendee, DroppedAttendee } from '../media/mediaSession.ts';

/** Everyone connected, each device separately, with you included even before Chime lists you. */
export function callAttendees({
  attendees,
  localAttendeeId,
  localUserId,
}: Pick<CallState, 'attendees' | 'localAttendeeId' | 'localUserId'>): CallAttendee[] {
  if (!localUserId || attendees.some((attendee) => attendee.attendeeId === localAttendeeId)) return attendees;
  return [...attendees, { attendeeId: localAttendeeId, userId: localUserId }];
}

/** Everyone in `attendees`, with people whose connection dropped back in their places. */
export function withDropped(attendees: CallAttendee[], dropped: DroppedAttendee[]): CallAttendee[] {
  const everyone = [...attendees];
  for (const { index, ...person } of dropped) everyone.splice(index, 0, person);
  return everyone;
}

export function memberDisplayName(member: SlackMember | undefined, fallback = 'Someone'): string {
  const profile = member?.profile;
  return profile?.display_name || profile?.real_name || member?.real_name || member?.name || fallback;
}

export function memberPronouns(member: SlackMember | undefined): string {
  const pronouns = member?.profile?.pronouns;
  return typeof pronouns === 'string' ? pronouns : '';
}

// Photos come from Slack's data; only plain https URLs reach an <img>.
function safeImageUrl(url: unknown): string {
  if (typeof url !== 'string') return '';
  try {
    return new URL(url).protocol === 'https:' ? url : '';
  } catch {
    return '';
  }
}

/** The biggest profile photo Slack has for someone (tiles can be large). */
export function memberPhotoUrl(member: SlackMember | undefined): string {
  const profile = member?.profile;
  return (
    safeImageUrl(profile?.image_original) ||
    safeImageUrl(profile?.image_1024) ||
    safeImageUrl(profile?.image_512) ||
    safeImageUrl(profile?.image_192)
  );
}

/** "#general", a DM partner's name, or "Huddle" when the conversation isn't loaded. */
export function conversationLabel(
  channel: SlackChannel | undefined,
  dmPartnerName: (userId: string) => string | undefined,
): string {
  if (!channel) return 'Huddle';
  const partner = typeof channel.user === 'string' ? channel.user : undefined;
  if (channel.is_im && partner) return dmPartnerName(partner) ?? 'Direct message';
  // Group DMs are named like "mpdm-ada--grace-1", which isn't worth showing.
  if (channel.is_mpim) return 'Group message';
  return channel.name ? `#${channel.name}` : 'Huddle';
}

export function peopleCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'person' : 'people'}`;
}

/** Stable hue per seed, so each person keeps "their" colour. */
export function avatarHue(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index++) hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  return hash % 360;
}

/** The first two letters, upper-cased, shown when someone has no usable photo. */
export function avatarInitials(name: string): string {
  return name.slice(0, 2).toUpperCase();
}

/** "4:07", "1:02:09": the elapsed call time. */
export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

export function speakerNames(first: string, second?: string) {
  if (!second) return [first];
  const a = first.split(' ')[0];
  const b = second.split(' ')[0];
  return a === b ? [first, second] : [a, b];
}

/** "Mia is talking", "Mia and Sam are talking", "Mia and 2 others are talking"; the head count while it's quiet. */
export function talkingTitle(names: string[], participantCount: number): string {
  const [first, second] = names;
  if (!first) return participantCount > 1 ? `${peopleCountLabel(participantCount)} here` : 'Just you';
  if (names.length === 1) return first === 'You' ? 'You are talking' : `${first} is talking`;
  if (names.length === 2) return `${first} and ${second === 'You' ? 'you' : second} are talking`;
  return `${first} and ${names.length - 1} others are talking`;
}
