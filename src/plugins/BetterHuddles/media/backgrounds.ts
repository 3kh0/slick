// Background blur and replacement through the Chime SDK's own processors. Their
// worker, WebAssembly and segmentation model load from static.sdkassets.chime.aws
// (the SDK's default paths, the CDN stock Slack loads Voice Focus from), and
// every frame is segmented locally.

import type ChimeLogger from 'amazon-chime-sdk-js/build/logger/Logger.js';
import type { VideoFrameProcessor } from './chimeSdk.ts';
import { coverCrop } from './backgroundImages.ts';
import type { BackgroundPlan } from './videoEffects.ts';

export type BackgroundSupport = { supported: true } | { supported: false; reason: string };

/** Why backgrounds can't work in this browser, before downloading anything. */
export function backgroundSupportHere(): BackgroundSupport {
  if (typeof WebAssembly !== 'object' || typeof Worker !== 'function')
    return { supported: false, reason: "This browser can't run them." };
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function')
    return { supported: false, reason: "This browser can't run them." };
  return { supported: true };
}

// The SDK checks support by loading its worker; once per page is enough.
let workerCheck: Promise<boolean> | null = null;

export class BackgroundUnavailable extends Error {}

export interface BackgroundProcessor {
  /** The frame on `input` with its background changed; blank until the model has loaded. */
  process: (input: HTMLCanvasElement, framerate: number) => Promise<HTMLCanvasElement | OffscreenCanvas>;
  destroy: () => Promise<void>;
}

function imageBlob(url: string): Blob {
  const comma = url.indexOf(',');
  const type = /^data:([^;,]+)/.exec(url)?.[1] ?? 'image/jpeg';
  const binary = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

/** An image cropped (not stretched) to `width`×`height`. */
async function coveringBlob(source: ImageBitmap, width: number, height: number): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const crop = coverCrop(source.width, source.height, width, height);
  canvas.getContext('2d')!.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Couldn't prepare the background"))),
      'image/jpeg',
      0.9,
    ),
  );
}

/** Starts blur or replacement; rejects with BackgroundUnavailable where the SDK can't run it. */
export async function createBackgroundProcessor(
  background: Exclude<BackgroundPlan, { kind: 'none' }>,
  chimeLogger?: ChimeLogger,
): Promise<BackgroundProcessor> {
  const here = backgroundSupportHere();
  if (!here.supported) throw new BackgroundUnavailable(here.reason);
  // Loaded on first use so pages without a background never evaluate the SDK.
  const sdk = await import('./chimeSdk.ts');
  if (!new sdk.DefaultBrowserBehavior().supportsBackgroundFilter())
    throw new BackgroundUnavailable("This browser can't run them.");
  const logger = chimeLogger ?? new sdk.NoOpLogger();
  workerCheck ??= sdk.BackgroundBlurVideoFrameProcessor.isSupported(undefined, { logger }).catch(() => false);
  if (!(await workerCheck)) {
    workerCheck = null;
    throw new BackgroundUnavailable("Couldn't load background effects. Check your connection.");
  }
  let processor: VideoFrameProcessor | undefined;
  let fitTo: ((width: number, height: number) => Promise<void>) | null = null;
  let release = () => {};
  if (background.kind === 'blur') {
    processor = await sdk.BackgroundBlurVideoFrameProcessor.create(undefined, { logger });
    if (!processor) throw new BackgroundUnavailable("Background blur couldn't start.");
  } else {
    const blob = imageBlob(background.url);
    const bitmap = await createImageBitmap(blob);
    const replacement = await sdk.BackgroundReplacementVideoFrameProcessor.create(undefined, {
      logger,
      imageBlob: blob,
    });
    if (!replacement) {
      bitmap.close();
      throw new BackgroundUnavailable("Background images couldn't start.");
    }
    processor = replacement;
    release = () => bitmap.close();
    let fitted = '';
    // The SDK stretches the image to the frame, so hand it one already cropped to the camera's shape.
    fitTo = async (width, height) => {
      const size = `${width}x${height}`;
      if (fitted === size || !width || !height) return;
      fitted = size;
      await replacement.setImageBlob(await coveringBlob(bitmap, width, height));
    };
  }
  const active = processor;
  return {
    async process(input, framerate) {
      await fitTo?.(input.width, input.height);
      const buffer = Object.assign(new sdk.CanvasVideoFrameBuffer(input), {
        width: input.width,
        height: input.height,
        framerate,
      });
      const [processed] = await active.process([buffer]);
      return processed?.asCanvasElement?.() ?? input;
    },
    async destroy() {
      release();
      await active.destroy();
    },
  };
}
