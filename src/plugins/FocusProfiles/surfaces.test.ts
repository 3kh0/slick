import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  composerDestinations,
  hidesDestinationOption,
  mergePages,
  mpimLabel,
  sidebarPageIds,
  viewConversation,
  withoutEmptySections,
  withoutHiddenChannels,
} from './surfaces.ts';

test('mpimLabel names the other people, or falls back to the handles', () => {
  const names: Record<string, string> = { U1: 'Ada', U2: 'Grace', U3: 'Me' };
  const nameOf = (id: string) => names[id];
  assert.equal(mpimLabel({ name: '@ada,grace', members: ['U1', 'U3', 'U2'] }, nameOf, 'U3'), 'Ada, Grace');
  assert.equal(mpimLabel({ name: '@ada,grace', members: ['U1', 'U9'] }, nameOf), 'ada, grace');
  assert.equal(mpimLabel({ name: 'mpdm-ada--grace-1' }), 'ada, grace');
  assert.equal(mpimLabel(undefined), 'Group DM');
});

test('viewConversation finds the channel behind a thread pane', () => {
  assert.equal(viewConversation({ id: 'thread', viewType: 'Thread', params: { threadId: 'C123-1797.0001' } }), 'C123');
  assert.equal(viewConversation({ id: 'C456', viewType: 'Channel' }), 'C456');
  assert.equal(viewConversation({ id: 'Vall_threads' }), 'Vall_threads');
  assert.equal(viewConversation(null), undefined);
});

test('withoutHiddenChannels drops hidden conversations from section menus and keeps the rest as is', () => {
  const hides = (id: unknown) => id === 'CX';
  const quiet = { channelsOrdered: ['CX'], mutedHiddenChannelsOrdered: ['C1'] };
  const sections = { S1: { channelsOrdered: ['CX', 'C1'], readHiddenChannelsOrdered: ['CX', 'C2'] }, S2: quiet };
  const out = withoutHiddenChannels(sections, hides);
  assert.deepEqual(out.S1, { channelsOrdered: ['CX', 'C1'], readHiddenChannelsOrdered: ['C2'] });
  assert.equal(out.S2, quiet);
  assert.equal(withoutHiddenChannels({ S2: quiet }, hides).S2, quiet);
});

test('withoutEmptySections drops sections left with only add buttons', () => {
  const heading = (id: string, channelIds: string[], isCollapsed = false) => [
    { type: 'spacer', key: `spacer-sectionHeading-${id}` },
    { type: 'sectionHeading', key: `sectionHeading-${id}`, channelIds, isCollapsed },
  ];
  const rows: Record<string, any>[] = [
    { type: 'spacer', key: 'top-padding-spacer' },
    ...heading('A', ['C1', 'C2']),
    { type: 'channel', id: 'C1' },
    ...heading('B', ['C3']),
    { type: 'addMore', key: 'addMoreChannels' },
    ...heading('C', ['C4'], true),
    ...heading('D', ['D1']),
    { type: 'addMore', key: 'addMoreDM' },
    ...heading('E', []),
    { type: 'addMore', key: 'addMoreE' },
    { type: 'spacer', key: 'spacer-footer' },
  ];
  const hidden = new Set(['C2', 'C3', 'D1']);
  const keys = withoutEmptySections(rows, (id) => hidden.has(id as string)).map((row) => row.key ?? row.id);
  assert.deepEqual(keys, [
    'top-padding-spacer',
    'spacer-sectionHeading-A',
    'sectionHeading-A',
    'C1',
    'spacer-sectionHeading-C',
    'sectionHeading-C',
    'spacer-sectionHeading-E',
    'sectionHeading-E',
    'addMoreE',
    'spacer-footer',
  ]);
  assert.equal(
    withoutEmptySections(rows, () => false),
    rows,
  );
});

test('sidebarPageIds reads the page links above the first divider', () => {
  const rows = [
    { type: 'spacer', key: 'top-padding-spacer', role: null },
    { type: 'pageLink', key: 'Punreads', role: 'treeitem' },
    { type: 'agentSessionsLink', key: 'CodeChannelsBrowser', role: 'treeitem' },
    { type: 'channel', key: 'C0', role: 'treeitem' },
    { type: 'divider', key: 'pagesDivider' },
    { type: 'channel', key: 'C1', role: 'treeitem' },
  ];
  assert.deepEqual(sidebarPageIds(rows), ['Punreads', 'CodeChannelsBrowser']);
});

test('mergePages follows the sidebar and keeps labels it cannot read', () => {
  const previous = [
    { id: 'Punreads', label: 'Unread messages' },
    { id: 'Pdrafts', label: 'Drafts & sent' },
  ];
  const labels: Record<string, string> = { CodeChannelsBrowser: 'Agent sessions' };
  assert.deepEqual(
    mergePages(previous, ['Punreads', 'CodeChannelsBrowser', 'Pnew_thing'], (id) => labels[id]),
    [
      { id: 'Punreads', label: 'Unread messages' },
      { id: 'CodeChannelsBrowser', label: 'Agent sessions' },
      { id: 'Pnew_thing', label: 'New thing' },
    ],
  );
  assert.equal(
    mergePages(previous, ['Punreads', 'Pdrafts'], () => undefined),
    previous,
  );
});

test('composerDestinations collects the picked conversation and every destination', () => {
  assert.deepEqual(
    composerDestinations({
      contextChannelId: 'C1',
      channelId: 'D3',
      draft: {
        destinations: [{ channel_id: 'C1' }, { channel_id: 'G2' }, { user_ids: ['U1', 'W2', 'nope'] }, null],
      },
    }),
    { conversations: ['C1', 'D3', 'G2'], people: ['U1', 'W2'] },
  );
  assert.deepEqual(composerDestinations({ draft: { destinations: [] } }), { conversations: [], people: [] });
});

test('hidesDestinationOption checks conversations and people, and keeps other rows', () => {
  const hides = { conversation: (id: string) => id === 'C1', person: (id: string) => id === 'U1' };
  assert.equal(hidesDestinationOption({ value: 'C1' }, hides), true);
  assert.equal(hidesDestinationOption({ value: 'C2' }, hides), false);
  assert.equal(hidesDestinationOption({ value: 'U1' }, hides), true);
  assert.equal(hidesDestinationOption({ value: 'workspace_invite' }, hides), false);
});
