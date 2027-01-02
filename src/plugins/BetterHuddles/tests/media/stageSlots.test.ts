import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fitGrid,
  groupParticipants,
  keepTileSlots,
  nameTiles,
  waitingEntry,
  tileIdentity,
  prioritizeHands,
  captionGrid,
  MAX_PARTICIPANT_TILE_HEIGHT,
  MIN_PARTICIPANT_TILE_HEIGHT,
  stageCells,
  stageSections,
  steadyRatio,
  stripTileSize,
  tileRatio,
  tileTextScale,
  PARTICIPANT_ASPECT_RATIO,
  type StageEntry,
  type TileRect,
} from '../../media/stageLayout.ts';

it('fits two cameras and two square photos beside a share, then scrolls for large groups', () => {
  const size = stripTileSize([9 / 16, 1, 9 / 16, 1], 512, 188, 12);
  assert.equal(size, 152);
  assert.equal(stripTileSize([1, 1], 512, 188, 12), 188);
  assert.equal(stripTileSize(Array(12).fill(1), 512, 188, 12), 96);
  assert.equal(stripTileSize([16 / 9, 1], 320, 148, 12), 110);
});

const photo = (userId: string): StageEntry => ({ kind: 'photo', key: `photo-${userId}`, userId, attendeeId: userId });
const video = (tileId: number, userId: string, isContent = false): StageEntry => ({
  kind: 'video',
  key: `tile-${tileId}`,
  tile: { tileId, userId, isLocal: false, isContent },
  userId,
  attendeeId: userId,
});

it('makes cameras square only when asked, and never shared screens', () => {
  const ratios = { 1: 9 / 16, 2: 2 };
  const camera = video(1, 'A');
  const share = video(2, 'A', true);
  assert.equal(tileRatio(camera, ratios, false), 9 / 16);
  assert.equal(tileRatio(camera, ratios, true), 1);
  assert.equal(tileRatio(share, ratios, true), 2);
  assert.equal(tileRatio(video(3, 'B', true), ratios, true), 16 / 9);
  assert.equal(tileRatio(photo('A'), ratios, false), 1);
});

function assertPacked(rects: TileRect[], width: number, height: number) {
  for (const [index, rect] of rects.entries()) {
    assert.ok(rect.width > 0 && rect.height > 0);
    assert.ok(rect.x >= 0 && rect.y >= 0);
    assert.ok(rect.x + rect.width <= width && rect.y + rect.height <= height);
    for (const other of rects.slice(index + 1)) {
      assert.ok(
        rect.x + rect.width <= other.x ||
          other.x + other.width <= rect.x ||
          rect.y + rect.height <= other.y ||
          other.y + other.height <= rect.y,
        'tiles must not overlap',
      );
    }
  }
}

describe('stage tiling', () => {
  it('keeps a screen share separate from five participants when a camera turns on', () => {
    const share = video(1, 'A', true);
    const photos = ['A', 'B', 'C', 'D', 'SELF'].map(photo);
    const before = stageSections([share, ...photos], null);
    const after = stageSections([share, photos[0], video(2, 'B'), ...photos.slice(2)], null);
    assert.deepEqual(before.main, [share]);
    assert.deepEqual(after.main, [share]);
    assert.deepEqual(
      after.sidebar.map((entry) => entry.userId),
      before.sidebar.map((entry) => entry.userId),
    );
    assert.equal(after.sidebar.length, 5);
  });

  it('shows all shares in the main area until one is expanded', () => {
    const entries = [video(1, 'A', true), video(2, 'B', true), photo('A'), photo('B')];
    assert.deepEqual(stageSections(entries, null).main, entries.slice(0, 2));
    const expanded = stageSections(entries, 'tile-2');
    assert.deepEqual(expanded.main, [entries[1]]);
    assert.deepEqual(expanded.sidebar, [entries[0], ...entries.slice(2)]);
    assert.equal(stageSections(entries.slice(2), 'tile-2').expanded, undefined);
    assert.deepEqual(stageSections(entries.slice(2), 'tile-2').main, entries.slice(2));
  });

  it('keeps everyone in one grid when no one is sharing', () => {
    const entries = [photo('A'), video(1, 'B'), photo('SELF')];
    assert.deepEqual(stageSections(entries, null).main, entries);
    assert.deepEqual(stageSections(entries, null).sidebar, []);
  });

  it('fits mixed share shapes and participant counts without overlap across window sizes', () => {
    for (const [width, height] of [
      [1600, 900],
      [900, 700],
      [420, 650],
      [350, 200],
    ]) {
      for (const ratios of [
        [16 / 9],
        [16 / 9, 1.5],
        [0.6, 2, 1.5],
        ...[2, 5, 9, 25].map((count) => Array(count).fill(PARTICIPANT_ASPECT_RATIO)),
      ]) {
        const rects = fitGrid(ratios, width, height, 12);
        assert.equal(rects.length, ratios.length);
        assertPacked(rects, width, height);
      }
    }
  });

  it('uses equal square participant tiles and centers an incomplete final row', () => {
    const rects = fitGrid(Array(5).fill(PARTICIPANT_ASPECT_RATIO), 1600, 900, 12);
    assert.equal(new Set(rects.map((rect) => `${rect.width}x${rect.height}`)).size, 1);
    assert.equal(rects[0].width, rects[0].height);
    assert.equal(new Set(rects.map((rect) => rect.y)).size, 2);
    const lastRow = rects.filter((rect) => rect.y === rects.at(-1)!.y);
    assert.ok(Math.abs(lastRow[0].x - (1600 - lastRow.at(-1)!.x - lastRow.at(-1)!.width)) <= 1);
  });

  it('stops tiles growing past the cap and keeps them centered', () => {
    const [alone] = fitGrid([1], 1600, 900, 12, { maxTileHeight: MAX_PARTICIPANT_TILE_HEIGHT });
    assert.deepEqual(alone, { x: 560, y: 210, width: 480, height: 480 });
    const pair = fitGrid([1, 16 / 9], 1600, 900, 12, { maxTileHeight: MAX_PARTICIPANT_TILE_HEIGHT });
    assert.deepEqual(
      pair.map((rect) => [rect.width, rect.height]),
      [
        [480, 480],
        [853, 480],
      ],
    );
    assert.equal(pair[0].y, pair[1].y);
    assert.equal(fitGrid([1], 1600, 900, 12)[0].height, 900);
    assert.equal(
      fitGrid(Array(9).fill(1), 1600, 900, 12, { maxTileHeight: MAX_PARTICIPANT_TILE_HEIGHT })[0].height,
      310,
    );
  });

  it('stops tiles shrinking past the minimum and lets the rows run past the bottom, starting at the top', () => {
    const limits = { minTileHeight: MIN_PARTICIPANT_TILE_HEIGHT, maxTileHeight: MAX_PARTICIPANT_TILE_HEIGHT };
    const rects = fitGrid(Array(20).fill(1), 800, 400, 12, limits);
    assert.ok(rects.every((rect) => rect.width === 160 && rect.height === 160));
    assert.equal(rects[0].y, 0);
    assert.equal(new Set(rects.map((rect) => rect.y)).size, 5);
    assert.equal(Math.max(...rects.map((rect) => rect.x + rect.width)) <= 800, true);
    assert.equal(rects.at(-1)!.y, 4 * 172);
    // Narrower than one minimum tile: the tile shrinks to the width instead of overflowing sideways.
    assert.deepEqual(fitGrid([16 / 9], 200, 100, 12, limits)[0], { x: 0, y: 0, width: 199, height: 112 });
    // Fits without hitting the minimum: unchanged.
    assert.deepEqual(fitGrid([1, 1], 1600, 900, 12, limits), fitGrid([1, 1], 1600, 900, 12, { maxTileHeight: 480 }));
  });

  it('returns no tiles without usable space', () => {
    assert.deepEqual(fitGrid([], 100, 100, 12), []);
    assert.deepEqual(fitGrid([1], 0, 100, 12), []);
    assert.deepEqual(fitGrid([1], 100, 0, 12), []);
  });

  it('packs square photos with portrait and landscape cameras at their actual shapes', () => {
    const ratios = [1, 9 / 16, 1, 16 / 9, 1];
    const rects = fitGrid(ratios, 1600, 900, 12);
    assertPacked(rects, 1600, 900);
    for (const [index, rect] of rects.entries()) {
      assert.ok(Math.abs(rect.width - rect.height * ratios[index]) < 1);
    }
    assert.equal(new Set(rects.map((rect) => rect.height)).size, 1);
    assert.ok(rects[1].width < rects[0].width);
    assert.ok(rects[3].width > rects[0].width);
  });
});

describe('tileTextScale', () => {
  it('is full size for big tiles and shrinks with the smaller side', () => {
    assert.equal(tileTextScale(640, 360), 1);
    assert.equal(tileTextScale(280, 140), 0.5);
    assert.equal(tileTextScale(300, 210), 0.75);
  });

  it('never goes below half size, so names stay readable', () => {
    assert.equal(tileTextScale(40, 30), 0.5);
  });
});
it('keeps both shares and all people in the grid and allows focusing a camera', () => {
  const entries = [video(1, 'A', true), video(2, 'B', true), video(3, 'A'), photo('B')];
  assert.deepEqual(stageSections(entries, 'tile-3').main, [entries[2]]);
  assert.deepEqual(stageSections(entries, 'tile-77').main, entries.slice(0, 2));
});
it('keeps the scrollable participant area entirely above the caption band', () => {
  for (const [w, h] of [
    [940, 540],
    [370, 420],
    [720, 340],
    [1200, 840],
  ])
    for (let count = 1; count <= 18; count++) {
      const { slot, rects } = captionGrid(
        Array.from({ length: count }, (_, i) => (i % 3 ? 1 : 1.6)),
        w,
        h,
        12,
        160,
        480,
        true,
      );
      assert.ok(slot);
      assert.equal(rects.length, count);
      assertPacked(rects, w, Math.max(h, ...rects.map((r) => r.y + r.height)));
      assert.ok(rects.every((r) => r.y + r.height <= slot.y - 12 || r.height <= 160));
    }
  const { slot, rects } = captionGrid([1, 1, 1, 1, 1], 960, 600, 12, 160, 480, true);
  assert.ok(slot && rects.every((r) => r.y + r.height <= slot.y - 12));
});

it('keeps people with a hand up ahead of cameras and out of compact photo groups', () => {
  const entries = [video(1, 'A', true), video(2, 'B'), ...['C', 'D', 'E', 'F', 'G', 'H'].map(photo)];
  const hands = new Set(['E']);
  const ranked = prioritizeHands(entries, hands);
  assert.deepEqual(
    ranked.slice(0, 3).map((t) => t.userId),
    ['A', 'E', 'B'],
  );
  const groups = groupParticipants(ranked, hands, true);
  assert.deepEqual(
    groups.map((g) => g.length),
    [1, 1, 1, 2, 3],
  );
  assert.deepEqual(groups.flat(), ranked);
  assert.equal(groupParticipants(entries, hands, false).length, entries.length);
});

it('keeps a small audio call full size until there is media to make room for', () => {
  const pair = [photo('A'), photo('B')];
  assert.equal(groupParticipants(pair, new Set(), true).length, 2);
  assert.equal(groupParticipants([video(1, 'A', true), ...pair], new Set(), true).length, 2);
});

it('shifts one row only as much as required and keeps its original stream shapes', () => {
  const ratios = [16 / 9, 1, 1];
  const { rects, slot } = captionGrid(ratios, 1500, 600, 12, 160, 480, true);
  assert.ok(slot);
  assert.equal(rects[0].height, fitGrid(ratios, 1500, 600, 12)[0].height);
  assert.equal(rects[0].height + rects[0].y, slot.y - 12);
  assert.equal(slot.y + slot.height, 600);
  assert.ok(rects[0].width > rects[1].width);
});

it('keeps one row and the latest caption visible in short windows', () => {
  for (const height of [120, 212, 240]) {
    const { rects, slot } = captionGrid([16 / 9, 1], 630, height, 12, 160, 480, true);
    assert.ok(slot && slot.height >= 44);
    assert.equal(rects.length, 2);
    assert.ok(rects.every((r) => r.y + r.height + 12 <= slot.y));
    assertPacked([...rects, slot], 630, height);
  }
});

it('fits two rows above captions when only a few pixels would scroll', () => {
  for (const ratios of [Array(4).fill(16 / 9), Array(6).fill(1)]) {
    const { rects, slot } = captionGrid(ratios, 935, 472, 12, 160, 480, true);
    assert.ok(slot && rects.at(-1)!.y + rects.at(-1)!.height + 12 <= slot.y);
    assert.equal(new Set(rects.map((rect) => rect.y)).size, 2);
  }
});

it('preserves the entire grid with overlay captions at every size', () => {
  for (const [width, height] of [
    [360, 180],
    [630, 319],
    [1280, 720],
  ]) {
    const ratios = [16 / 9, 1, 1, 1];
    const overlay = captionGrid(ratios, width, height, 12, 160, 480, true, true);
    assert.deepEqual(overlay.rects, captionGrid(ratios, width, height, 12, 160, 480, false).rects);
    assert.ok(overlay.slot && overlay.slot.y + overlay.slot.height === height);
  }
});

it('reserves a bottom band even before speech and keeps a landscape camera beside a photo', () => {
  const ratios = [16 / 9, 1];
  const { slot, rects } = captionGrid(ratios, 960, 700, 12, 160, 480, true);
  assert.deepEqual(slot, { x: 0, y: 548, width: 485, height: 152 });
  assert.equal(rects[0].y, rects[1].y);
  assert.equal(rects[0].x + rects[0].width + 12, rects[1].x);
  const square = captionGrid(ratios, 700, 700, 12, 160, 480, true);
  assert.equal(square.rects[0].y, square.rects[1].y);
  const off = captionGrid(ratios, 960, 700, 12, 160, 480, false);
  assert.equal(off.slot, null);
  assert.deepEqual(off.rects, rects);
});

it('leaves six audio participants in two rows of three and keeps odd groups compact beside video', () => {
  const people = ['A', 'B', 'C', 'D', 'E', 'F'].map(photo);
  const groups = groupParticipants(people, new Set(), true);
  assert.deepEqual(
    groups,
    people.map((person) => [person]),
  );
  const positions = fitGrid(
    groups.map(() => 1),
    960,
    520,
    12,
  );
  assert.deepEqual(
    positions.map((r) => r.y),
    [0, 0, 0, 266, 266, 266],
  );
  const mixed = [video(1, 'G'), ...people];
  assert.deepEqual(
    groupParticipants(mixed, new Set(), true).map((g) => g.length),
    [1, 4, 2],
  );
  assert.deepEqual(
    groupParticipants(mixed.slice(0, -1), new Set(), true).map((g) => g.length),
    [1, 2, 3],
  );
  assert.deepEqual(groupParticipants(mixed, new Set(), false).flat(), mixed);
});

it('groups camera-off tiles without oversized remainders or demoting pins or raised hands', () => {
  const pinned = { ...photo('pinned'), pinned: true };
  const hand = photo('hand');
  const hands = new Set(['hand']);
  const featured = [video(1, 'presenter', true), pinned, hand, video(2, 'camera')];
  for (let count = 0; count <= 24; count++) {
    const photos = Array.from({ length: count }, (_, i) => photo(String(i)));
    const entries = [...featured, ...photos];
    const groups = groupParticipants(entries, hands, true);
    assert.deepEqual(groups.flat(), entries);
    assert.deepEqual(
      groups.slice(0, featured.length),
      featured.map((entry) => [entry]),
    );
    const sizes = groups.slice(featured.length).map((group) => group.length);
    assert.equal(sizes.length, Math.ceil(count / 4));
    assert.ok(sizes.every((size) => size <= 4 && (count === 1 || size >= 2)));
    assert.equal(sizes.filter((size) => size === 3).length, count > 1 ? count % 2 : 0);
    assert.deepEqual(
      groupParticipants(entries, hands, false),
      entries.map((entry) => [entry]),
    );
    assert.deepEqual(
      groupParticipants(photos, hands, true),
      photos.map((entry) => [entry]),
    );
  }
});

it('centers the last three photos across the same four columns with seven or eleven photos', () => {
  for (const count of [7, 11]) {
    const entries = [video(1, 'camera'), ...Array.from({ length: count }, (_, i) => photo(String(i)))];
    const groups = groupParticipants(entries, new Set(), true);
    const rects = fitGrid([16 / 9, ...groups.slice(1).map(() => 1)], 1775, 982, 12, { maxTileHeight: 480 });
    const cells = stageCells(groups, rects);
    const last = cells.at(-1)!;
    assert.equal(last.group.length, 7);
    assert.equal(last.alignLeft, false);
    assert.equal(last.width, 2 * last.height + 12);
    assert.ok(Math.abs(2 * last.x + last.width - 1775) <= 1);
    const [a, b, c, d, e, f, g] = entries.slice(-7);
    assert.deepEqual(last.group, [a, b, e, f, c, d, g]);
    assert.deepEqual(
      cells.slice(0, -1).flatMap((cell) => cell.group),
      entries.slice(0, -7),
    );
    assert.deepEqual(groups.flat(), entries);
  }
});

it('keeps a trio aligned with the left of its column alongside a camera', () => {
  const entries = [video(1, 'camera'), ...['A', 'B', 'C'].map(photo)];
  const groups = groupParticipants(entries, new Set(), true);
  const cells = stageCells(groups, fitGrid([16 / 9, 1], 1500, 480, 12));
  assert.equal(cells.length, 2);
  assert.equal(cells[1].alignLeft, true);
});

it('groups invited and joining people with camera-off participants when compact grouping is active', () => {
  const invited: StageEntry[] = ['D', 'E', 'F'].map((userId) => ({
    kind: 'invited',
    key: 'invited-' + userId,
    userId,
    attendeeId: null,
    status: userId === 'E' ? 'joining-soon' : 'invited',
  }));
  const people = [...['A', 'B', 'C'].map(photo), ...invited];
  const entries = [video(1, 'camera'), video(2, 'camera2'), ...people];
  const groups = groupParticipants(entries, new Set(), true);
  assert.deepEqual(
    groups.map((group) => group.length),
    [1, 1, 4, 2],
  );
  assert.deepEqual(groups.flat(), entries);
  assert.equal(groupParticipants(entries, new Set(), false).length, entries.length);
  assert.equal(groupParticipants(people, new Set(), true).length, people.length);
});

it('fills a camera vacancy without reordering unrelated attendees or confusing their share', () => {
  const start = [video(1, 'X', true), video(2, 'A'), video(3, 'B'), photo('C'), photo('D')];
  const after = [start[0], start[2], photo('A'), start[3], start[4]];
  const previous = start.map(tileIdentity);
  assert.deepEqual(keepTileSlots(after, previous, new Set(), false).map(tileIdentity), previous);
  assert.deepEqual(
    keepTileSlots(after, previous, new Set(), true).map((t) => t.userId),
    ['X', 'B', 'A', 'C', 'D'],
  );
  assert.notEqual(tileIdentity(video(4, 'A', true)), tileIdentity(photo('A')));
});

it('packs portrait, wide and square videos above bottom-anchored captions', () => {
  for (const [w, h] of [
    [370, 420],
    [820, 470],
    [1024, 720],
    [1400, 900],
    [1920, 1080],
  ]) {
    for (const ratios of [
      [9 / 16, 2.4, 1, 1, 1],
      [16 / 9, 4 / 3, 9 / 16],
      [1.5, 1.6, 1.78, 1, 1, 1, 1],
      [2.8],
      [1, 1],
    ]) {
      const { rects, slot } = captionGrid(ratios, w, h, 12, 0, 480, true);
      assert.ok(slot);
      assert.equal(slot.y + slot.height, h);
      assert.equal(rects.length, ratios.length);
      assertPacked([...rects, slot], w, h);
      rects.forEach((r, i) => assert.equal(r.width, Math.floor(r.height * ratios[i])));
    }
  }
});

it('keeps the same tile from waiting to connected, and tells two devices apart', () => {
  const waiting = nameTiles(['A', 'B'].map(waitingEntry), new Map());
  const first = nameTiles([waitingEntry('B'), photo('A')], waiting.names);
  assert.deepEqual(first.entries.map(tileIdentity), ['user-B', 'user-A']);
  const phone: StageEntry = { kind: 'photo', key: 'photo-phone', userId: 'A', attendeeId: 'phone' };
  const both = nameTiles([phone, photo('A')], first.names);
  assert.deepEqual(both.entries.map(tileIdentity), ['person-phone', 'user-A']);
  // The phone keeps its tile when the first device goes.
  assert.deepEqual(nameTiles([phone], both.names).entries.map(tileIdentity), ['person-phone']);
});

it('leaves everyone where they were as the call connects', () => {
  const start = nameTiles(['A', 'B', 'C'].map(waitingEntry), new Map());
  const next = nameTiles([waitingEntry('A'), waitingEntry('B'), photo('C')], start.names);
  const previous = start.entries.map(tileIdentity);
  const joined = nameTiles([waitingEntry('B'), photo('A'), photo('C')], next.names);
  for (const compact of [true, false])
    assert.deepEqual(keepTileSlots(joined.entries, previous, new Set(), compact).map(tileIdentity), previous);
});

it('ignores the small shape changes that come with video quality', () => {
  assert.equal(steadyRatio(undefined, 1.5), 1.5);
  for (const [width, height] of [
    [960, 544],
    [480, 272],
    [320, 176],
  ])
    assert.equal(steadyRatio(16 / 9, width / height), 16 / 9);
  assert.equal(steadyRatio(16 / 9, 16 / 10), 16 / 10);
  assert.equal(steadyRatio(16 / 9, 9 / 16), 9 / 16);
});

it('keeps two shares side by side however near the other arrangement is', () => {
  const rows = (ratios: number[]) => {
    const tops = fitGrid(ratios, 1520, 1072, 12, { maxTileHeight: 480, minTileHeight: 160 }).map(({ y }) => y);
    return [...new Set(tops)].map((top) => tops.filter((y) => y === top).length);
  };
  const wide = 16 / 9;
  assert.deepEqual(rows([wide, wide, wide, wide, 1]), [2, 1, 2]);
  for (const near of [960 / 544, 480 / 272, 1280 / 718, 320 / 176])
    for (const changed of [0, 1, 2, 3]) {
      const ratios = [wide, wide, wide, wide, 1];
      ratios[changed] = near;
      assert.deepEqual(rows(ratios), [2, 1, 2], `${near} at ${changed}`);
    }
});
