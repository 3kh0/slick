import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanShoutyTitle,
  parseBranding,
  replacements,
  thumbDimensions,
  videoIdOf,
  youtubeFrameUrls,
} from './branding.ts';

test('videoIdOf reads every YouTube link shape', () => {
  assert.equal(videoIdOf('https://www.youtube.com/watch?v=5_Fayfx2NUM'), '5_Fayfx2NUM');
  assert.equal(videoIdOf('https://www.youtube.com/watch?feature=share&v=5_Fayfx2NUM&t=10'), '5_Fayfx2NUM');
  assert.equal(videoIdOf('https://youtu.be/5_Fayfx2NUM?si=abc'), '5_Fayfx2NUM');
  assert.equal(videoIdOf('https://m.youtube.com/shorts/5_Fayfx2NUM'), '5_Fayfx2NUM');
  assert.equal(videoIdOf('https://www.youtube.com/live/5_Fayfx2NUM'), '5_Fayfx2NUM');
  assert.equal(videoIdOf('https://www.youtube.com/@kurzgesagt'), null);
  assert.equal(videoIdOf('https://www.youtube.com/watch?v=tooshort'), null);
  assert.equal(videoIdOf('https://example.com/watch?v=5_Fayfx2NUM'), null);
  assert.equal(videoIdOf(undefined), null);
});

test('youtubeFrameUrls prefers maxres then hq for 1, 2 or 3', () => {
  assert.deepEqual(youtubeFrameUrls('5_Fayfx2NUM', 0), [
    'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres1.jpg',
    'https://i.ytimg.com/vi/5_Fayfx2NUM/hq1.jpg',
  ]);
  assert.deepEqual(youtubeFrameUrls('5_Fayfx2NUM', 0.5), [
    'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres2.jpg',
    'https://i.ytimg.com/vi/5_Fayfx2NUM/hq2.jpg',
  ]);
  assert.deepEqual(youtubeFrameUrls('5_Fayfx2NUM', 0.8), [
    'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres3.jpg',
    'https://i.ytimg.com/vi/5_Fayfx2NUM/hq3.jpg',
  ]);
  assert.deepEqual(youtubeFrameUrls('5_Fayfx2NUM', 1), [
    'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres3.jpg',
    'https://i.ytimg.com/vi/5_Fayfx2NUM/hq3.jpg',
  ]);
});

test('parseBranding keeps community submissions and falls back to DeArrow and YouTube frames', () => {
  assert.deepEqual(
    parseBranding('5_Fayfx2NUM', {
      titles: [{ title: 'How >Cisplatin saved >Philipp', original: false, votes: 1 }],
      thumbnails: [{ timestamp: 3.9, original: false, votes: 2 }],
      randomTime: 0.5,
    }),
    {
      title: 'How Cisplatin saved Philipp',
      thumbCandidates: [
        'https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM&time=3.9',
        'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres2.jpg',
        'https://i.ytimg.com/vi/5_Fayfx2NUM/hq2.jpg',
      ],
    },
  );
  assert.deepEqual(
    parseBranding('5_Fayfx2NUM', {
      titles: [{ title: 'Better', votes: 0 }],
      thumbnails: [{ timestamp: null, original: true, votes: 9 }],
      randomTime: 0.5,
    }),
    { title: 'Better', thumbCandidates: [] },
  );
  assert.deepEqual(
    parseBranding('5_Fayfx2NUM', {
      titles: [{ title: 'Better', votes: 1 }],
      thumbnails: [],
      randomTime: 0.26,
    }),
    {
      title: 'Better',
      thumbCandidates: [
        'https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM',
        'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres1.jpg',
        'https://i.ytimg.com/vi/5_Fayfx2NUM/hq1.jpg',
      ],
    },
  );
  assert.deepEqual(
    parseBranding('5_Fayfx2NUM', {
      titles: [],
      thumbnails: [],
      randomTime: 0.81,
    }),
    {
      title: undefined,
      thumbCandidates: [
        'https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM',
        'https://i.ytimg.com/vi/5_Fayfx2NUM/maxres3.jpg',
        'https://i.ytimg.com/vi/5_Fayfx2NUM/hq3.jpg',
      ],
    },
  );
  assert.deepEqual(parseBranding('5_Fayfx2NUM', { titles: [{ title: 'Worse', votes: -1 }], thumbnails: [] }), {
    title: undefined,
    thumbCandidates: [],
  });
  assert.deepEqual(parseBranding('5_Fayfx2NUM', { titles: [{ title: 'Same', original: true, votes: 3 }] }), {
    title: undefined,
    thumbCandidates: [],
  });
  assert.deepEqual(parseBranding('5_Fayfx2NUM', null), { title: undefined, thumbCandidates: [] });
});

test('cleanShoutyTitle normalizes ALL CAPS titles and shouty words without mangling normal ones', () => {
  assert.equal(cleanShoutyTitle('THIS CHANGED EVERYTHING'), 'This changed everything');
  assert.equal(cleanShoutyTitle("I'M DONE WITH THIS! HERE'S WHY"), "I'm done with this! Here's why");
  assert.equal(cleanShoutyTitle('Why You Should NEVER Use This API'), 'Why You Should never Use This API');
  assert.equal(cleanShoutyTitle('STOP Doing This in HTML'), 'Stop Doing This in HTML');
  assert.equal(cleanShoutyTitle('I Built an AI Agent in Rust'), undefined);
  assert.equal(cleanShoutyTitle('Olivia Rodrigo - Good 4 u (Official Video)'), undefined);
  assert.equal(cleanShoutyTitle(undefined), undefined);
});

test('replacements follow the Replace and formatTitles settings', () => {
  const thumbUrl = 'https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM&time=1.5';
  const branding = { title: 'Better', thumbUrl };
  assert.deepEqual(replacements(branding, 'all'), { title: 'Better', thumbUrl });
  assert.deepEqual(replacements(branding, 'titles'), { title: 'Better', thumbUrl: undefined });
  assert.deepEqual(replacements(branding, 'thumbnails'), { title: undefined, thumbUrl });
  assert.deepEqual(replacements(branding, 'all', thumbUrl), { title: 'Better', thumbUrl: undefined });
  assert.deepEqual(replacements(null, 'all', undefined, 'THIS IS INSANE', true), {
    title: 'This is insane',
    thumbUrl: undefined,
  });
  assert.deepEqual(replacements(null, 'thumbnails', undefined, 'THIS IS INSANE', true), {
    title: undefined,
    thumbUrl: undefined,
  });
  assert.deepEqual(replacements(null, 'all', undefined, 'THIS IS INSANE', false), {
    title: undefined,
    thumbUrl: undefined,
  });
  assert.deepEqual(replacements(null, 'all'), { title: undefined, thumbUrl: undefined });
});

test('thumbDimensions matches swapped thumbnail aspect ratio', () => {
  assert.equal(thumbDimensions(undefined, 400, 225), undefined);
  assert.deepEqual(thumbDimensions('https://i.ytimg.com/vi/5_Fayfx2NUM/hq2.jpg', 400, 225), {
    thumbWidth: 480,
    thumbHeight: 360,
  });
  assert.deepEqual(thumbDimensions('https://i.ytimg.com/vi/5_Fayfx2NUM/maxres2.jpg', 400, 300), {
    thumbWidth: 640,
    thumbHeight: 360,
  });
  assert.deepEqual(
    thumbDimensions('https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM&time=1.5', 400, 225),
    { thumbWidth: 640, thumbHeight: 360 },
  );
  assert.deepEqual(
    thumbDimensions('https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM', 400, 300),
    { thumbWidth: 640, thumbHeight: 480 },
  );
  assert.deepEqual(
    thumbDimensions('https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM', 225, 400),
    { thumbWidth: 360, thumbHeight: 640 },
  );
  assert.deepEqual(thumbDimensions('https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=5_Fayfx2NUM'), {
    thumbWidth: 640,
    thumbHeight: 360,
  });
});
