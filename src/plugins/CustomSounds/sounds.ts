export { isNotificationSound } from '../../app/api/notificationSounds.ts';

export function customSoundUrl(path: string): string {
  const extension = /\.[a-z0-9]{1,8}$/i.exec(path)?.[0] ?? '.mp3';
  return `slick-custom-sounds://current/sound${extension}?p=${encodeURIComponent(path)}`;
}
