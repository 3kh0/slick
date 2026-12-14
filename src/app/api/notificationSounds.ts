// Slack serves notification sounds from slack-edge.com as fixed names plus a
// content hash; matching on the name survives Slack redeploys.

/** Slack's notification sound names, as of 4.52.155. */
export const SOUND_NAMES = new Set([
  'animal_stick',
  'b2',
  'been_tree',
  'boop',
  'channel_message',
  'channel_message_2x',
  'complete_quest_requirement',
  'confirm_delivery',
  'flitterbug',
  'here_you_go_lighter',
  'hi_flowers_hit',
  'hummus',
  'item_pickup',
  'knock_brush',
  'save_and_checkout',
]);

/** `boop-1a2b3c4d.mp3` -> `boop`. The hash is optional. */
const ASSET = /^([a-z0-9_]+?)(?:-[0-9a-f]{6,32})?\.(?:aac|m4a|mp3|oga|ogg|opus|wav)$/i;

/** Restricted to Slack's origins so a user-sent `boop.mp3` isn't replaced. */
export function isNotificationSound(src: string, base: string): boolean {
  let url: URL;
  try {
    url = new URL(src, base);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;

  const origin = new URL(base).origin;
  if (!/(^|\.)slack-edge\.com$/i.test(url.hostname) && url.origin !== origin) return false;

  const file = url.pathname.slice(url.pathname.lastIndexOf('/') + 1);
  const name = ASSET.exec(file)?.[1];
  return !!name && SOUND_NAMES.has(name.toLowerCase());
}

type Sound = (source: string) => string | undefined;

export function createSoundHook() {
  const listeners = new Set<Sound>();
  const swapped = new Map<HTMLMediaElement, { source: string; replacement: string }>();
  let restore: (() => void) | undefined;

  function reset() {
    for (const [element, { source, replacement }] of swapped) {
      if (element.src === replacement) element.src = source;
    }
    swapped.clear();
  }

  function install() {
    const prototype = HTMLMediaElement.prototype;
    const play = prototype.play;
    if (typeof play !== 'function' || !Object.getOwnPropertyDescriptor(prototype, 'play')?.configurable) return;
    function patched(this: HTMLMediaElement) {
      const previous = swapped.get(this);
      if (previous && previous.replacement !== this.src) swapped.delete(this);
      const source = swapped.get(this)?.source ?? (this.src || this.currentSrc);
      if (source && isNotificationSound(source, location.href)) {
        let next = source;
        for (const listener of listeners) {
          try {
            next = listener(source) || next;
          } catch (error) {
            console.error('[slick] notification sound hook threw', error);
          }
        }
        if (next !== source || swapped.has(this)) {
          if (this.src !== next) this.src = next;
          if (next === source) swapped.delete(this);
          else swapped.set(this, { source, replacement: this.src });
        }
      }
      return play.call(this);
    }
    prototype.play = patched;
    return () => {
      if (prototype.play === patched) prototype.play = play;
    };
  }

  return (listener: Sound) => {
    if (!listeners.size) restore = install();
    listeners.add(listener);
    return () => {
      if (!listeners.delete(listener)) return;
      reset();
      if (!listeners.size) restore?.();
    };
  };
}
