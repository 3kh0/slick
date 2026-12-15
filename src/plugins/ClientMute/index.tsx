// Mutes a person in a huddle on your side only: hides their screen share and silences the
// huddle audio while they are the active speaker. Slack mixes all voices into one stream,
// so audio is gated on Slack's active-speaker signal, not removed per person.
//
// The optional voice removal talks to a helper process on 127.0.0.1:8787 that the user runs
// separately. It is reached with plain fetch because the helper returns binary audio, which
// the page-bridge fetch (text bodies only) cannot carry.

import { SlickPlugin, type MenuTemplateItem } from '$slick';
import * as meta from './meta.ts';

const MENU_KEY = 'slick-client-mute__huddle-toggle';
const CONTENT_SUFFIX = '#content';

type PeerMenuProps = { peerId?: string; userId?: string };
type MenuFromTemplateProps = { template?: MenuTemplateItem[] };
type PeerContextValue = { peerId: string; userId: string };
type VisibleTile = { attendeeId?: unknown };
type HuddleSdk = { setVisibleVideoTiles?: (tiles: unknown) => unknown };
/** the HuddleConnectionManager class, found by its methods */
type ConnectionClass = {
  getInstance(): { getHuddlesSdk(): unknown };
  prototype: { setHuddlesSdk: (sdk: unknown) => unknown };
};
type PeersState = { peers?: { byId?: Record<string, { userId?: string } | undefined> } };
type SpeakerState = { peers?: { speakingPeerId?: string } };
type VolumeCallback = (id: string, volume: number | null) => void;
/** Chime's audio video facade, reached through the huddles SDK */
type VolumeFacade = {
  realtimeSubscribeToVolumeIndicator(id: string, cb: VolumeCallback): void;
  realtimeUnsubscribeFromVolumeIndicator?(id: string, cb?: VolumeCallback): void;
};

/**
 * Chime volume, scaled 0 to 1 by the SDK. Measured in a live huddle: speech is above about 0.14
 * and silence is 0. The feed runs within about 40 ms of the audio.
 */
const SPEAKING_VOLUME = 0.14;
/** keep the gate closed this long after the muted person goes quiet */
const GATE_HOLD_MS = 300;
/** ignore volume readings older than this */
const VOLUME_STALE_MS = 500;

/** the exact bytes of an array, as a request body */
const toBody = (a: Float32Array): ArrayBuffer =>
  a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength) as ArrayBuffer;

const HELPER_URL = 'http://127.0.0.1:8787';
const HELPER_RATE = 8000;
/** audio sent to the helper in blocks of 2 s, this is also the delay you hear */
const HELPER_BLOCK = HELPER_RATE * 2;
/** seconds of the muted person talking alone, used to learn their voice */
const ENROLL_SECONDS = 5;

/**
 * Plays the huddle audio with one voice removed by the local helper. It listens to the
 * remote audio track, sends 2 s blocks to the helper and plays what comes back, a few
 * seconds late. Slack's own playback is muted by the plugin while this runs.
 */
class VoicePipeline {
  enrolled = false;
  private readonly ctx: AudioContext;
  private readonly src: MediaStreamAudioSourceNode;
  private readonly node: ScriptProcessorNode;
  private block = new Float32Array(HELPER_BLOCK);
  private filled = 0;
  private nextPlay = 0;
  private enrollParts: Float32Array[] = [];
  private enrollSamples = 0;
  private enrolling = false;
  private soloEnergy = 0;
  private failures = 0;
  private dead = false;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    stream: MediaStream,
    private readonly id: string,
    private readonly isSolo: () => boolean,
    private readonly onEnrolled: () => void,
    private readonly onFail: () => void,
    private readonly log: (...args: unknown[]) => void,
  ) {
    this.ctx = new AudioContext({ sampleRate: HELPER_RATE });
    this.src = this.ctx.createMediaStreamSource(stream);
    this.node = this.ctx.createScriptProcessor(4096, 1, 1);
    this.node.onaudioprocess = (e) => this.onAudio(e.inputBuffer.getChannelData(0));
    this.src.connect(this.node);
    // connected so it keeps running, it writes no output so it stays silent
    this.node.connect(this.ctx.destination);
    this.ctx.resume().catch(() => {});
  }

  stop() {
    this.dead = true;
    this.node.onaudioprocess = null;
    try {
      this.src.disconnect();
      this.node.disconnect();
    } catch {}
    this.ctx.close().catch(() => {});
    fetch(`${HELPER_URL}/forget?id=${encodeURIComponent(this.id)}`, { method: 'POST' }).catch(() => {});
  }

  private fail() {
    if (this.dead) return;
    this.failures += 1;
    if (this.failures >= 3) {
      this.log('Voice helper stopped answering, going back to the gate');
      this.onFail();
    }
  }

  private onAudio(data: Float32Array) {
    if (this.dead) return;
    if (!this.enrolled) {
      this.collectEnroll(data);
      return;
    }
    let i = 0;
    while (i < data.length) {
      const n = Math.min(data.length - i, HELPER_BLOCK - this.filled);
      this.block.set(data.subarray(i, i + n), this.filled);
      this.filled += n;
      i += n;
      if (this.filled === HELPER_BLOCK) {
        const full = this.block.slice();
        this.filled = 0;
        this.processBlock(full);
      }
    }
  }

  /** keep only audio from moments the muted person talks alone */
  private collectEnroll(data: Float32Array) {
    if (this.enrolling || !this.isSolo()) return;
    this.enrollParts.push(data.slice());
    this.enrollSamples += data.length;
    for (let i = 0; i < data.length; i += 16) this.soloEnergy += data[i] * data[i];
    // two seconds of someone talking and only zeros, this browser gives no remote audio to Web Audio
    if (this.enrollSamples >= 2 * HELPER_RATE && this.soloEnergy < 1e-6) {
      this.log('Captured silence from the huddle audio, going back to the gate');
      this.onFail();
      return;
    }
    if (this.enrollSamples < ENROLL_SECONDS * HELPER_RATE) return;
    const all = new Float32Array(this.enrollSamples);
    let at = 0;
    for (const part of this.enrollParts) {
      all.set(part, at);
      at += part.length;
    }
    this.enrollParts = [];
    this.enrollSamples = 0;
    this.enrolling = true;
    fetch(`${HELPER_URL}/enroll?id=${encodeURIComponent(this.id)}`, { method: 'POST', body: toBody(all) })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        this.enrolled = true;
        this.failures = 0;
        this.onEnrolled();
      })
      .catch(() => this.fail())
      .finally(() => {
        this.enrolling = false;
      });
  }

  private processBlock(block: Float32Array) {
    this.chain = this.chain.then(async () => {
      if (this.dead) return;
      let out = block;
      try {
        const r = await fetch(`${HELPER_URL}/process?id=${encodeURIComponent(this.id)}`, {
          method: 'POST',
          body: toBody(block),
        });
        if (!r.ok) throw new Error(String(r.status));
        out = new Float32Array(await r.arrayBuffer());
        this.failures = 0;
      } catch {
        this.fail();
        if (this.dead) return;
      }
      this.play(out);
    });
  }

  private play(out: Float32Array) {
    const buf = this.ctx.createBuffer(1, out.length, HELPER_RATE);
    const ch = buf.getChannelData(0);
    ch.set(out);
    // short fades so block joins do not click
    const fade = Math.min(40, out.length >> 1);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      ch[i] *= k;
      ch[out.length - 1 - i] *= k;
    }
    const node = this.ctx.createBufferSource();
    node.buffer = buf;
    node.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    if (this.nextPlay < now + 0.05) this.nextPlay = now + 0.05;
    node.start(this.nextPlay);
    this.nextPlay += out.length / HELPER_RATE;
  }
}

/** muted user ids, the value is always true */
type MuteMap = Record<string, true>;

export default class ClientMute extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['rememberAcrossHuddles', 'removeVoice'];

  /** muted for the current huddle, cleared when a new huddle connects */
  private session: MuteMap = {};
  /** muted across huddles, only read when rememberAcrossHuddles is on */
  private remembered: MuteMap = {};

  private readonly PeerContext = React.createContext<PeerContextValue | null>(null);
  private readonly wrappedSdks = new WeakSet<object>();
  /** the last tile list Slack pushed, so a toggle can apply at once */
  private lastTiles: VisibleTile[] = [];
  private connection: ConnectionClass | null = null;
  /** set in stop(), so SDK wrappers Slack still holds pass tiles through */
  private stopped = false;
  /** peer connections seen, so remote audio tracks can be switched */
  private readonly pcs = new Set<RTCPeerConnection>();
  private originalSetRemote: RTCPeerConnection['setRemoteDescription'] | null = null;
  private unsubscribe: (() => void) | null = null;
  private lastSpeaker: string | undefined;
  /** latest per-attendee volume from Chime */
  private readonly volumes = new Map<string, { v: number; t: number }>();
  private readonly subscribed = new Set<string>();
  private lastById: unknown;
  private pipe: VoicePipeline | null = null;
  private pipeUser: string | null = null;
  private soloSince: number | null = null;
  private readonly mediaTouched = new Set<HTMLMediaElement>();
  private gateClosed = false;
  private gateUntil = 0;
  private gateTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onVolume: VolumeCallback = (id, volume) => {
    this.volumes.set(id, { v: volume ?? 0, t: Date.now() });
    this.trackSolo();
    this.evaluateGate();
  };
  private originalSetHuddlesSdk: ConnectionClass['prototype']['setHuddlesSdk'] | null = null;

  async start() {
    this.stopped = false;
    this.remembered = (await this.api.storage.get<MuteMap>('mutedPeople', {})) ?? {};
    if (this.api.signal.aborted) return;

    this.api.patchComponent<PeerMenuProps>('HuddlePeerTileMenu', (Original) => (props) => {
      const { peerId, userId } = props;
      const value = React.useMemo(() => (peerId && userId ? { peerId, userId } : null), [peerId, userId]);
      return (
        <this.PeerContext.Provider value={value}>
          <Original {...props} />
        </this.PeerContext.Provider>
      );
    });

    this.api.patchComponent<MenuFromTemplateProps>('MenuFromTemplate', (Original) => (props) => {
      const peer = React.useContext(this.PeerContext);
      const template = props.template;
      if (peer && Array.isArray(template) && !template.some((it) => it?.key === MENU_KEY)) {
        const item = this.menuItem(peer);
        // sit above "Pin participant", else go last
        const pin = template.findIndex((it) => typeof it?.label === 'string' && /^pin/i.test(it.label));
        const next = pin >= 0 ? [...template.slice(0, pin), item, ...template.slice(pin)] : [...template, item];
        return <Original {...props} template={next} />;
      }
      return <Original {...props} />;
    });

    this.hookHuddleSdk();
    this.hookAudio();
    this.log('Started');
  }

  stop() {
    this.stopped = true;
    // needs this.connection, so before it is cleared below
    this.stopPipeline();
    this.resetVolumes();
    // show any hidden screen shares again, the wrappers now pass everything
    this.reapplyTiles();
    if (this.connection && this.originalSetHuddlesSdk) {
      this.connection.prototype.setHuddlesSdk = this.originalSetHuddlesSdk;
    }
    this.connection = null;
    this.originalSetHuddlesSdk = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.originalSetRemote) {
      RTCPeerConnection.prototype.setRemoteDescription = this.originalSetRemote;
      this.originalSetRemote = null;
    }
    this.setRemoteAudio(true);
    this.pcs.clear();
  }

  onSettingsChange(changed: string[]) {
    if (changed.includes('removeVoice') && !this.config.removeVoice) this.stopPipeline();
  }

  /** track peer connections, and gate audio when Slack's active speaker changes */
  private hookAudio() {
    const proto = RTCPeerConnection.prototype;
    const original = proto.setRemoteDescription;
    this.originalSetRemote = original;
    // oxlint-disable-next-line no-this-alias -- the patched prototype method below has its own `this`
    const self = this;
    proto.setRemoteDescription = function (this: RTCPeerConnection, ...args: any[]) {
      self.pcs.add(this);
      return (original as any).apply(this, args);
    };
    const store = this.api.redux.getStore();
    this.unsubscribe =
      store?.subscribe(() => {
        this.syncVolumeSubscriptions();
        const speaker = (this.api.redux.getRawState() as SpeakerState | undefined)?.peers?.speakingPeerId;
        if (speaker === this.lastSpeaker) return;
        this.lastSpeaker = speaker;
        this.applyAudioGate();
      }) ?? null;
  }

  private facade(): VolumeFacade | undefined {
    try {
      const sdk = this.connection?.getInstance().getHuddlesSdk() as
        | { audioVideoFacadeSubscriber?: { audioVideoFacade?: VolumeFacade } }
        | null
        | undefined;
      const facade = sdk?.audioVideoFacadeSubscriber?.audioVideoFacade;
      return typeof facade?.realtimeSubscribeToVolumeIndicator === 'function' ? facade : undefined;
    } catch {
      return undefined;
    }
  }

  /** listen to each attendee's volume, resubscribed when Slack drops them */
  private syncVolumeSubscriptions() {
    const byId = (this.api.redux.getRawState() as PeersState | undefined)?.peers?.byId;
    if (!byId || byId === this.lastById) return;
    const facade = this.facade();
    if (!facade) return;
    this.lastById = byId;
    for (const id of Object.keys(byId)) {
      if (this.subscribed.has(id)) continue;
      try {
        facade.realtimeSubscribeToVolumeIndicator(id, this.onVolume);
        this.subscribed.add(id);
      } catch (err) {
        this.log('Could not watch volume', err);
      }
    }
    for (const id of this.subscribed) {
      if (!(id in byId)) {
        this.subscribed.delete(id);
        this.volumes.delete(id);
      }
    }
  }

  private resetVolumes() {
    const facade = this.facade();
    for (const id of this.subscribed) {
      try {
        facade?.realtimeUnsubscribeFromVolumeIndicator?.(id, this.onVolume);
      } catch {}
    }
    this.subscribed.clear();
    this.volumes.clear();
    this.lastById = undefined;
    this.gateClosed = false;
    if (this.gateTimer) clearTimeout(this.gateTimer);
    this.gateTimer = null;
  }

  /** close the gate while a muted person is the loudest voice, with a short hold */
  private evaluateGate() {
    if (this.stopped) return;
    const muted = this.mutedAttendeeIds();
    if (muted.size === 0) return this.setGate(false);
    const now = Date.now();
    let mutedLevel = 0;
    let otherLevel = 0;
    for (const [id, { v, t }] of this.volumes) {
      if (id === 'self' || now - t > VOLUME_STALE_MS) continue;
      if (muted.has(id)) mutedLevel = Math.max(mutedLevel, v);
      else otherLevel = Math.max(otherLevel, v);
    }
    // close only while the muted person talks alone, anyone else speaking opens it again
    const loud = mutedLevel >= SPEAKING_VOLUME && otherLevel < SPEAKING_VOLUME;
    if (loud) {
      this.gateUntil = now + GATE_HOLD_MS;
      return this.setGate(true);
    }
    if (otherLevel >= SPEAKING_VOLUME || now >= this.gateUntil) {
      return this.setGate(false);
    }
    // still holding, look again when the hold ends
    if (this.gateTimer) clearTimeout(this.gateTimer);
    this.gateTimer = setTimeout(() => this.evaluateGate(), this.gateUntil - now + 10);
  }

  /** the first remote audio track, the mixed huddle audio */
  private remoteTrack(): MediaStreamTrack | undefined {
    for (const pc of this.pcs) {
      if (pc.connectionState === 'closed') continue;
      for (const receiver of pc.getReceivers()) {
        if (receiver.track?.kind === 'audio') return receiver.track;
      }
    }
    return undefined;
  }

  /** mute or unmute Slack's own playback elements for the huddle audio */
  private setPlaybackMuted(muted: boolean) {
    const ids = new Set<string>();
    for (const pc of this.pcs) {
      for (const r of pc.getReceivers()) {
        if (r.track?.kind === 'audio') ids.add(r.track.id);
      }
    }
    if (muted) {
      for (const el of Array.from(document.querySelectorAll<HTMLMediaElement>('audio,video'))) {
        const stream = el.srcObject;
        if (stream instanceof MediaStream && stream.getAudioTracks().some((t) => ids.has(t.id))) {
          el.muted = true;
          this.mediaTouched.add(el);
        }
      }
    } else {
      for (const el of this.mediaTouched) el.muted = false;
      this.mediaTouched.clear();
    }
  }

  private attendeeOf(userId: string): string | undefined {
    const byId = (this.api.redux.getRawState() as PeersState | undefined)?.peers?.byId;
    return Object.entries(byId ?? {}).find(([, p]) => p?.userId === userId)?.[0];
  }

  /** track how long the pipeline's person has been talking alone */
  private trackSolo() {
    if (!this.pipeUser) return;
    const target = this.attendeeOf(this.pipeUser);
    const now = Date.now();
    let mine = 0;
    let other = 0;
    for (const [id, { v, t }] of this.volumes) {
      if (id === 'self' || now - t > VOLUME_STALE_MS) continue;
      if (id === target) mine = Math.max(mine, v);
      else other = Math.max(other, v);
    }
    const solo = mine >= SPEAKING_VOLUME && other < SPEAKING_VOLUME;
    if (!solo) this.soloSince = null;
    else if (this.soloSince === null) this.soloSince = now;
  }

  private async startPipeline(userId: string) {
    if (this.pipe || !this.config.removeVoice || this.stopped) return;
    const track = this.remoteTrack();
    if (!track) return;
    // use the very stream Slack plays, Chromium may give silence for a copy of a remote track
    const el = Array.from(document.querySelectorAll<HTMLMediaElement>('audio,video')).find(
      (e) => e.srcObject instanceof MediaStream && e.srcObject.getAudioTracks().some((t) => t.id === track.id),
    );
    const stream = el?.srcObject instanceof MediaStream ? el.srcObject : new MediaStream([track]);
    try {
      const r = await fetch(`${HELPER_URL}/health`);
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      this.log('Voice helper is not running, using the gate');
      return;
    }
    if (this.pipe || this.stopped) return;
    this.pipeUser = userId;
    this.soloSince = null;
    this.pipe = new VoicePipeline(
      stream,
      userId,
      () => this.soloSince !== null && Date.now() - this.soloSince >= 400,
      () => this.setPlaybackMuted(true),
      () => this.stopPipeline(),
      (...a) => this.log(...a),
    );
    this.log('Voice removal started, learning their voice');
  }

  private stopPipeline() {
    this.pipe?.stop();
    this.pipe = null;
    this.pipeUser = null;
    this.soloSince = null;
    this.setPlaybackMuted(false);
    this.applyAudioGate();
  }

  private setGate(closed: boolean) {
    if (closed === this.gateClosed) return;
    this.gateClosed = closed;
    this.setRemoteAudio(!closed);
  }

  /** silence huddle audio while a muted person is talking */
  private applyAudioGate() {
    if (this.stopped) return;
    // per-person volume is available, it decides
    if (this.subscribed.size > 0) return this.evaluateGate();
    const speaker = this.lastSpeaker;
    const gate = !!speaker && speaker !== 'self' && this.mutedAttendeeIds().has(speaker);
    this.setRemoteAudio(!gate);
  }

  private setRemoteAudio(enabled: boolean) {
    if (this.pipe) {
      // the pipeline needs the track running, so mute playback instead of the track
      this.setPlaybackMuted(this.pipe.enrolled || !enabled);
      return;
    }
    for (const pc of this.pcs) {
      if (pc.connectionState === 'closed') {
        this.pcs.delete(pc);
        continue;
      }
      for (const receiver of pc.getReceivers()) {
        if (receiver.track?.kind === 'audio') receiver.track.enabled = enabled;
      }
    }
  }

  /** HuddleConnectionManager, the class that holds the huddles SDK */
  private connectionClass(): ConnectionClass | undefined {
    const mod = this.api.getExport<{ s: ConnectionClass }>(
      (exp: any) =>
        typeof exp?.s === 'function' &&
        typeof exp.s.getInstance === 'function' &&
        typeof exp.s.prototype?.setHuddlesSdk === 'function',
    );
    return mod?.s;
  }

  /**
   * Every new huddles SDK goes through setHuddlesSdk. Wrap each one so its
   * setVisibleVideoTiles leaves out muted screen shares.
   */
  private hookHuddleSdk() {
    const cls = this.connectionClass();
    if (!cls) {
      this.log('HuddleConnectionManager not found, screen share mute is off');
      return;
    }
    this.connection = cls;
    const original = cls.prototype.setHuddlesSdk;
    this.originalSetHuddlesSdk = original;
    // a plain function, so `this` is the manager Slack calls it on
    // oxlint-disable-next-line no-this-alias -- the patched prototype method below has its own `this`
    const self = this;
    cls.prototype.setHuddlesSdk = function (this: unknown, sdk: unknown) {
      if (!self.config.rememberAcrossHuddles) self.session = {};
      self.lastTiles = [];
      self.stopPipeline();
      self.resetVolumes();
      self.wrapSdk(sdk);
      return original.call(this, sdk);
    };
    // a huddle may already be running when the plugin starts
    this.wrapSdk(cls.getInstance().getHuddlesSdk());
  }

  private wrapSdk(sdk: unknown) {
    if (!sdk || typeof sdk !== 'object' || this.wrappedSdks.has(sdk)) return;
    const target = sdk as HuddleSdk;
    const original = target.setVisibleVideoTiles;
    if (typeof original !== 'function') return;
    this.wrappedSdks.add(sdk);
    target.setVisibleVideoTiles = (tiles: unknown) => {
      if (this.stopped) return original.call(sdk, tiles);
      if (Array.isArray(tiles)) this.lastTiles = tiles as VisibleTile[];
      return original.call(sdk, this.filterTiles(tiles));
    };
  }

  private filterTiles(tiles: unknown): unknown {
    if (!Array.isArray(tiles)) return tiles;
    const muted = this.mutedAttendeeIds();
    if (muted.size === 0) return tiles;
    return tiles.filter((tile: VisibleTile) => {
      const id = tile?.attendeeId;
      if (typeof id !== 'string' || !id.endsWith(CONTENT_SUFFIX)) return true;
      return !muted.has(id.slice(0, -CONTENT_SUFFIX.length));
    });
  }

  /** attendee ids of everyone currently muted, found through the peers in state */
  private mutedAttendeeIds(): Set<string> {
    const muted = new Set<string>();
    const byId = (this.api.redux.getRawState() as PeersState | undefined)?.peers?.byId;
    if (!byId) return muted;
    for (const [attendeeId, peer] of Object.entries(byId)) {
      if (peer?.userId && this.isMuted(peer.userId)) muted.add(attendeeId);
    }
    return muted;
  }

  private isMuted(userId: string): boolean {
    return !!this.session[userId] || (!!this.config.rememberAcrossHuddles && !!this.remembered[userId]);
  }

  private menuItem(peer: PeerContextValue): MenuTemplateItem {
    const muted = this.isMuted(peer.userId);
    return {
      key: MENU_KEY,
      // TODO: only hides their screen share, audio mute is not built yet
      label: muted ? 'Unmute for me' : 'Mute for me',
      click: () => this.setMuted(peer.userId, !muted),
    };
  }

  private setMuted(userId: string, mute: boolean) {
    if (mute) this.session[userId] = true;
    else delete this.session[userId];

    if (this.config.rememberAcrossHuddles) {
      const next = { ...this.remembered };
      if (mute) next[userId] = true;
      else delete next[userId];
      this.remembered = next;
      this.api.storage
        .set('mutedPeople', next)
        .then((ok) => {
          if (!ok) this.log('Could not save the mute');
        })
        .catch((err: unknown) => this.log('Could not save the mute', err));
    }
    this.reapplyTiles();
    if (mute) this.startPipeline(userId).catch((err) => this.log('Voice removal failed to start', err));
    else if (this.pipeUser === userId) this.stopPipeline();
    this.applyAudioGate();
  }

  /** push the last tile list through again so a toggle takes effect now */
  private reapplyTiles() {
    try {
      const sdk = this.connection?.getInstance().getHuddlesSdk() as HuddleSdk | null | undefined;
      // the wrapper filters, so pass the raw list it saved
      if (sdk?.setVisibleVideoTiles && this.lastTiles.length > 0) {
        sdk.setVisibleVideoTiles(this.lastTiles);
      }
    } catch (err) {
      this.log('Could not reapply tiles', err);
    }
  }
}
