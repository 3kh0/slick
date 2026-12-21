export type Branding = { title?: string; thumbUrl?: string };
export type Replace = 'all' | 'titles' | 'thumbnails';

type Submission = { title?: unknown; timestamp?: unknown; original?: unknown; votes?: unknown };
type BrandingResponse = { titles?: Submission[]; thumbnails?: Submission[]; randomTime?: unknown };

export const VIDEO_ID = /^[\w-]{11}$/;

export function videoIdOf(url: string | undefined): string | null {
  const match = url?.match(
    /^https?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/,
  );
  return match?.[1] ?? null;
}

const accepted = (submission: Submission | undefined): submission is Submission =>
  typeof submission?.votes === 'number' && submission.votes >= 0;

const counts = (submission: Submission | undefined): submission is Submission =>
  accepted(submission) && !submission.original;

export const thumbnailUrl = (videoId: string, time: number | null) =>
  time === null
    ? `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${videoId}`
    : `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${videoId}&time=${time}`;

export function youtubeFrameUrls(videoId: string, randomTime: number) {
  const frame = Math.min(3, Math.max(1, Math.floor(randomTime * 3) + 1));
  return [`https://i.ytimg.com/vi/${videoId}/maxres${frame}.jpg`, `https://i.ytimg.com/vi/${videoId}/hq${frame}.jpg`];
}

export function parseBranding(videoId: string, response: unknown): { title?: string; thumbCandidates: string[] } {
  const { titles, thumbnails, randomTime } = (response ?? {}) as BrandingResponse;
  let title: string | undefined;
  const firstTitle = Array.isArray(titles) ? titles[0] : undefined;
  if (counts(firstTitle) && typeof firstTitle.title === 'string' && firstTitle.title.trim()) {
    title = firstTitle.title.replace(/(^|\s)>(\S)/g, '$1$2');
  }
  const thumbCandidates: string[] = [];
  const firstThumb = Array.isArray(thumbnails) ? thumbnails[0] : undefined;
  if (accepted(firstThumb)) {
    if (!firstThumb.original && typeof firstThumb.timestamp === 'number') {
      thumbCandidates.push(thumbnailUrl(videoId, firstThumb.timestamp));
      if (typeof randomTime === 'number') thumbCandidates.push(...youtubeFrameUrls(videoId, randomTime));
    }
  } else if (typeof randomTime === 'number') {
    thumbCandidates.push(thumbnailUrl(videoId, null), ...youtubeFrameUrls(videoId, randomTime));
  }
  return { title, thumbCandidates };
}

const isAllCapsWord = (word: string) => /[A-Z]/.test(word) && !/[a-z]/.test(word);
const hasVowel = (word: string) => /[AEIOUY]/.test(word);
const fixPronounI = (word: string) => (/^i(?:'(?:m|ve|ll|d))?$/i.test(word) ? `I${word.slice(1).toLowerCase()}` : word);

export function cleanShoutyTitle(title: string | undefined): string | undefined {
  if (!title) return undefined;
  const letterWords = title.match(/[A-Za-z]+(?:'[A-Za-z]+)*/g) ?? [];
  const multiLetter = letterWords.filter((w) => w.length >= 2);
  if (multiLetter.length === 0) return undefined;

  const mostlyCaps = multiLetter.filter(isAllCapsWord).length / multiLetter.length > 0.6;
  let formatted: string;
  if (mostlyCaps) {
    let sentenceStart = true;
    formatted = title.replace(/([A-Za-z]+(?:'[A-Za-z]+)*)|([.!?]+\s+|:\s+|\s+[-–—|]\s+)/g, (match, word, sep) => {
      if (sep) {
        sentenceStart = true;
        return sep;
      }
      const lower = fixPronounI(word.toLowerCase());
      const out = sentenceStart ? lower[0].toUpperCase() + lower.slice(1) : lower;
      sentenceStart = false;
      return out;
    });
  } else {
    formatted = title.replace(/[A-Za-z]+(?:'[A-Za-z]+)*/g, (word, offset: number) => {
      if (word.length < 4 || !isAllCapsWord(word) || !hasVowel(word)) return word;
      const lower = word.toLowerCase();
      return offset === 0 ? lower[0].toUpperCase() + lower.slice(1) : lower;
    });
  }
  return formatted !== title ? formatted : undefined;
}

export function replacements(
  branding: Branding | null,
  replace: Replace,
  originalThumbUrl?: string,
  originalTitle?: string,
  formatTitles = false,
) {
  const thumbUrl =
    replace !== 'titles' && branding?.thumbUrl && branding.thumbUrl !== originalThumbUrl
      ? branding.thumbUrl
      : undefined;
  const title =
    replace !== 'thumbnails'
      ? (branding?.title ?? (formatTitles ? cleanShoutyTitle(originalTitle) : undefined))
      : undefined;
  return { title, thumbUrl };
}

export function thumbDimensions(
  thumbUrl: string | undefined,
  videoWidth?: number,
  videoHeight?: number,
): { thumbWidth: number; thumbHeight: number } | undefined {
  if (!thumbUrl) return undefined;
  if (/\/hq[123]\.jpg$/.test(thumbUrl)) return { thumbWidth: 480, thumbHeight: 360 };
  if (/\/maxres[123]\.jpg$/.test(thumbUrl)) return { thumbWidth: 640, thumbHeight: 360 };
  if (videoWidth && videoHeight && videoWidth > 0 && videoHeight > 0) {
    const scale = 640 / Math.max(videoWidth, videoHeight);
    return {
      thumbWidth: Math.round(videoWidth * scale),
      thumbHeight: Math.round(videoHeight * scale),
    };
  }
  return { thumbWidth: 640, thumbHeight: 360 };
}
