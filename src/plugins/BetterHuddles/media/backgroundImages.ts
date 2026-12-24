// Uploaded backgrounds stay in Slick’s local storage. Only Slack presets need a download.

import { createValueStore } from '../valueStore.ts';
import { MAX_BACKGROUND_IMAGES, type BackgroundImage } from './videoEffects.ts';

const KEY_PREFIX = 'background:';
// One stored value; the web extension caps a value at 256 KiB.
export const MAX_IMAGE_URL_LENGTH = 200_000;
const SIZES = [1280, 960, 640];
const QUALITIES = [0.85, 0.7, 0.55];

export async function backgroundImageBlob(url: string): Promise<Blob> {
  if (url.startsWith('https://a.slack-edge.com/')) {
    const response = await fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
  }
  if (!url.startsWith('data:image/')) throw new Error('Invalid background image');
  const comma = url.indexOf(',');
  const type = /^data:([^;,]+)/.exec(url)?.[1] ?? 'image/jpeg';
  const binary = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

/** Scaled down (never up) to fit `maxWidth`×`maxHeight`, keeping its shape. */
export function fitWithin(width: number, height: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The part of a `sourceWidth`×`sourceHeight` image that covers a target of another shape, centered. */
export function coverCrop(sourceWidth: number, sourceHeight: number, targetWidth: number, targetHeight: number) {
  const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const width = targetWidth / scale;
  const height = targetHeight / scale;
  return { x: (sourceWidth - width) / 2, y: (sourceHeight - height) / 2, width, height };
}

/** A JPEG data URL of the image, as large as fits one storage value. */
export async function prepareBackgroundImage(file: Blob): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("That file isn't an image this browser can open.");
  }
  try {
    for (const size of SIZES) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, size, size);
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
      for (const quality of QUALITIES) {
        const url = canvas.toDataURL('image/jpeg', quality);
        if (url.length <= MAX_IMAGE_URL_LENGTH) return url;
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("That image couldn't be made small enough to keep.");
}

type ImageStorage = {
  entries<T>(prefix: string): Promise<Map<string, T>>;
  set(key: string, value: unknown): Promise<boolean>;
  delete(key: string): Promise<boolean>;
};

const isImageUrl = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('data:image/') && value.length <= MAX_IMAGE_URL_LENGTH;

/** Images in the order you added them; `load` reads them from storage. */
export function createBackgroundLibrary(storage: ImageStorage, now: () => number = Date.now) {
  const images = createValueStore<BackgroundImage[]>([]);
  return {
    images,
    async load(): Promise<void> {
      const stored = await storage.entries<{ url?: unknown; addedAt?: unknown }>(KEY_PREFIX);
      const loaded = [...stored]
        .filter(([, value]) => isImageUrl(value?.url))
        .map(([key, value]) => ({
          id: key.slice(KEY_PREFIX.length),
          url: value.url as string,
          addedAt: Number(value.addedAt) || 0,
        }))
        .toSorted((a, b) => a.addedAt - b.addedAt)
        .slice(0, MAX_BACKGROUND_IMAGES)
        .map(({ id, url }) => ({ id, url }));
      images.set(loaded);
    },
    async add(file: Blob): Promise<BackgroundImage> {
      if (images.get().length >= MAX_BACKGROUND_IMAGES)
        throw new Error(`You can keep up to ${MAX_BACKGROUND_IMAGES} backgrounds. Remove one first.`);
      const url = await prepareBackgroundImage(file);
      const image = { id: `bg-${now().toString(36)}`, url };
      if (!(await storage.set(`${KEY_PREFIX}${image.id}`, { url, addedAt: now() })))
        throw new Error("Couldn't save the image. Slick's storage may be full.");
      images.update((current) => [...current, image]);
      return image;
    },
    async remove(id: string): Promise<void> {
      await storage.delete(`${KEY_PREFIX}${id}`);
      images.update((current) => current.filter((image) => image.id !== id));
    },
  };
}

export type BackgroundLibrary = ReturnType<typeof createBackgroundLibrary>;
