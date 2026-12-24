import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  JOIN_THUNK,
  multiDeviceRequest,
  PREVIEW_THUNK,
  TAKEN_OVER_THUNKS,
  takeOverRequest,
  thunkRequest,
  withoutPreview,
} from '../takeOver.ts';

describe('takeOverRequest', () => {
  it('takes over huddles in channels, private channels, DMs and group DMs', () => {
    for (const channelId of ['C06V73WGACB', 'G0123ABCD', 'D0ABCDEF1']) {
      assert.deepEqual(takeOverRequest({ channelId, entryPoint: 'channel_header' }), { channelId, muted: false });
    }
  });

  it('keeps the muted flag Slack asked for', () => {
    assert.deepEqual(takeOverRequest({ channelId: 'C1234', muted: true }), { channelId: 'C1234', muted: true });
  });

  it('leaves standalone huddles and malformed calls to Slack', () => {
    assert.equal(takeOverRequest({ channelId: 'C1234', isStandaloneHuddle: true }), null);
    assert.equal(takeOverRequest({ channelId: '' }), null);
    assert.equal(takeOverRequest({ channelId: 'U1234' }), null);
    assert.equal(takeOverRequest({ channelId: 'C1234&token=x' }), null);
    assert.equal(takeOverRequest(undefined), null);
    assert.equal(takeOverRequest('C1234'), null);
  });
});

describe('TAKEN_OVER_THUNKS', () => {
  it("replaces Slack's preview window and its direct join, keeping its checks before them", () => {
    assert.deepEqual(TAKEN_OVER_THUNKS, ['openHuddleInviteWindowWithPreviewThunk', 'startHuddle']);
  });
});

describe('withoutPreview', () => {
  it('skips the preview and keeps everything else Slack asked for', () => {
    const args = { channelId: 'C1234', threadTs: '1.2', muted: true };
    assert.deepEqual(withoutPreview(args), { ...args, overrideJoinPreview: true });
    assert.equal('overrideJoinPreview' in args, false);
  });

  it('leaves huddles Slack keeps alone', () => {
    const args = { channelId: 'C1234', isStandaloneHuddle: true };
    assert.equal(withoutPreview(args), args);
    assert.equal(withoutPreview(undefined), undefined);
  });
});

describe('multiDeviceRequest', () => {
  it("reads the modal's channel and the callback that carries on Slack's start flow", () => {
    const onConfirm = () => {};
    const action = { type: 'openHuddleMultiDeviceModalUsingSideEffect', payload: { channelId: 'C1234', onConfirm } };
    assert.deepEqual(multiDeviceRequest([action]), { channelId: 'C1234', onConfirm });
  });

  it('leaves the modal to Slack without a callback or a conversation', () => {
    assert.equal(multiDeviceRequest([{ payload: { channelId: 'C1234' } }]), null);
    assert.equal(multiDeviceRequest([{ payload: { channelId: '', onConfirm: () => {} } }]), null);
    assert.equal(multiDeviceRequest([]), null);
  });
});

describe('thunkRequest', () => {
  it("reads the preview side effect's action payload", () => {
    const action = { type: 'openHuddleInviteWithPreviewUsingSideEffect', payload: { channelId: 'C1234' } };
    assert.deepEqual(thunkRequest(PREVIEW_THUNK, [action]), { channelId: 'C1234', muted: false });
    assert.equal(thunkRequest(PREVIEW_THUNK, [{ channelId: 'C1234' }]), null);
    assert.equal(thunkRequest(PREVIEW_THUNK, []), null);
  });

  it("reads startHuddle's own arguments", () => {
    assert.deepEqual(thunkRequest(JOIN_THUNK, [{ channelId: 'D0ABCDEF1', muted: true }]), {
      channelId: 'D0ABCDEF1',
      muted: true,
    });
    assert.equal(thunkRequest(JOIN_THUNK, [{ channelId: 'C1234', isStandaloneHuddle: true }]), null);
  });
});
