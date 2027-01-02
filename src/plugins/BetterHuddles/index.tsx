import { SlickPlugin } from '$slick';
import { callEvents, CAPTIONS_SETTLE_MS, captionsChange, headcount, type CallEvent } from './callEvents.ts';
import { isHuddleEndModal } from './huddleRestart.ts';
import { SHARE_AUDIO_LOST, ShareCancelled, shareDisplay, type ShareSource } from './media/shareAudio.ts';
import { createHuddleCall, type CallState, type HuddleCall } from './huddleCall.ts';
import { resumeHuddleAfterReload, saveHuddleForReload } from './huddleResume.ts';
import { createBackgroundLibrary } from './media/backgroundImages.ts';
import { BACKGROUND_PRESETS } from './media/backgroundPresets.ts';
import { videoPlan } from './media/videoEffects.ts';
import { createMediaSession, prepareMedia } from './media/mediaSession.ts';
import { type NoiseSuppression } from './media/voiceFocus.ts';
import * as meta from './meta.ts';
import { loadPreferences, savePreferences, takeOldNoiseSuppressionOff } from './preferences.ts';
import { huddleParticipantKey, pickAnchor, routeChannelId } from './prejoin.ts';
import { findHuddleThread, type HuddleThread, type ThreadTarget } from './huddleThread.ts';
import {
  createSlackScope,
  createSlackThread,
  isChildWindowProvider,
  isClipboardHandler,
  isModalContainer,
  isThreadPane,
  isWindowContext,
  type SlackScopeParts,
  type SlackThreadProps,
} from './slackThread.tsx';
import { inviteHuddleMember, completeInviteSearch, parsePendingInvitees, pendingInviteeKey } from './huddleInvite.ts';
import { roomTopic, setHuddleTopic } from './huddleTopic.ts';
import { callWithFallback, candidateTeams, preferTeam, readLocalConfigTeams, routeTeamId } from './slackApi.ts';
import {
  MULTI_DEVICE_THUNK,
  STOP_THUNK,
  TOGGLE_THUNKS,
  multiDeviceRequest,
  TAKEN_OVER_THUNKS,
  takeOverRequest,
  thunkRequest,
  withoutPreview,
  type TakeOverRequest,
} from './takeOver.ts';
import type { Burst, PickerProps } from './ui/CallAppearance.tsx';
import type { Reaction } from './media/peer.ts';
import { HuddleSettingsPanel } from './ui/SettingsDialog.tsx';
import { Icon } from './ui/icons.tsx';
import type { SettingsPage } from './ui/context.ts';
import { CallApp, CallWindow } from './ui/CallWindow.tsx';
import {
  isActiveCall,
  isHuddleShortcut,
  isMuteShortcut,
  releasesMuteShortcut,
  layoutAfterLeaving,
  layoutForPlacement,
  placementForLayout,
  PLACEMENT_AFTER_CLOSE,
  railTabState,
  type CallSurface,
  type InlineLayout,
  type LayoutSetting,
  type RailTabState,
} from './ui/callNavigation.ts';
import { createHuddleHistory } from './ui/huddleHistory.ts';
import { RailTabTitle } from './ui/RailTab.tsx';
import { HUDDLE_TAB_ID, isRailTabs, withHuddleTab, type RailTab } from './ui/railTabs.ts';
import { SidebarDock } from './ui/SidebarDock.tsx';
import { conversationLabel, memberDisplayName } from './ui/callText.ts';
import { huddleUiContext, type HuddleUiServices, type ProfileHover, type SidebarPage } from './ui/context.ts';
import { CALL_WINDOW_CSS } from './ui/styles.ts';
import { createPipWindow } from './ui/pipWindow.ts';
import { createPopoutMemory } from './ui/popoutWindow.ts';
import { PrejoinPopover, type PrejoinChoice } from './ui/PrejoinPopover.tsx';
import { installShareOverlay } from './ui/shareOverlay.ts';
import { createCallPresentation, prepareCallDocument } from './ui/presentation.ts';
import { AUTO_PIP_FRAME_PREFIX, PIP_FRAME_PREFIX, pipLayoutAt, pipStartSize } from './ui/windowRect.ts';
import { transcriptFileName, transcriptText } from './transcript.ts';
import { addPresence, createToasts } from './toasts.ts';
import { createTranscriptStore } from './transcriptStore.ts';
import { createValueStore } from './valueStore.ts';

// Slack's Huddle button in a conversation's header (with its "More call options" half).
const HEADER_BUTTON = '.p-huddle_channel_header_button__container';
// Slack's switch-huddle or thread confirmation can sit between the click and startHuddle.
const SKIP_PREVIEW_MS = 60_000;
// Buttons that start or join a huddle; right-clicking one shows the preview even when it's skipped.
const JOIN_BUTTONS =
  '[data-qa="huddle_channel_header_button__start_button"], [data-qa="huddle_msg_join_button"], .p-huddles_active_tile__button';
const FIBER_HOPS = 30;
// Joins and leaves in a bigger huddle aren't worth a message each.
const QUIET_ABOVE = 15;

type PrejoinSession = { channelId: string; otherDevice: boolean; close: () => void };
type ReactRoot = { render: (node: React.ReactNode) => void; unmount: () => void };
type ReactDomClient = { createRoot: (container: Element) => ReactRoot };

// react-dom/client: Slack's own copy, so the window renders with the React that's already on the page.
// Slack's bundle re-exports only `createRoot`, so it's recognised by React's "not a DOM container" error (#299).
const isReactDomClient = (exp: any): exp is ReactDomClient => {
  const createRoot = exp?.createRoot;
  if (typeof createRoot !== 'function') return false;
  return typeof exp.hydrateRoot === 'function' || String(createRoot).includes('formatProdErrorMessage(299)');
};

export default class BetterHuddles extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'members', 'channels', 'elements', 'rtm'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  // Moving the call UI must not restart its media session.
  static readonly liveSettings = Object.keys(meta.settings);
  private readonly huddleSettings = createValueStore<meta.HuddleSettings>({ ...this.config });
  private readonly settingsPage = createValueStore<SettingsPage>('General');
  private readonly effectDrafts = new Map<string, { name: string; source: string }>();
  private settingsDialog?: HTMLDialogElement;
  private openSettings = (section: SettingsPage = 'General', doc = document) => {
    this.settingsPage.set(section);
    if (this.settingsDialog?.open) {
      this.settingsDialog.ownerDocument.defaultView?.focus();
      return;
    }
    if (!this.reactDom || !this.call) return;
    if (doc === document) this.focusSlack();
    const dialog = doc.createElement('dialog');
    dialog.className = 'sbh-settings-dialog';
    dialog.setAttribute('aria-label', 'Better Huddles settings');
    dialog.setAttribute('closedby', 'any');
    doc.body.append(dialog);
    const root = this.reactDom.createRoot(dialog);
    const Provider = huddleUiContext().Provider;
    const ui = this.services(this.call, doc, doc === document ? 'slack' : 'popout');
    const Settings = () => {
      const page = React.useSyncExternalStore(this.settingsPage.subscribe, this.settingsPage.get);
      return (
        <Provider value={ui}>
          <header className="sbh-settings-heading">
            {page === 'Effects' && (
              <button
                type="button"
                className="sbh-icon-button"
                aria-label="Back to Video"
                title="Back to Video"
                onClick={() => this.settingsPage.set('Video')}
              >
                <Icon name="back" size={18} />
              </button>
            )}
            <h1>{page === 'Effects' ? 'Effect editor' : 'Better Huddles'}</h1>
            <button
              className="sbh-icon-button"
              type="button"
              aria-label="Close settings"
              onClick={() => dialog.close()}
            >
              <Icon name="x" size={18} />
            </button>
          </header>
          <HuddleSettingsPanel page={page} navigate={this.settingsPage.set} />
        </Provider>
      );
    };
    const cleanup = () => {
      doc.defaultView?.removeEventListener('pagehide', cleanup);
      dialog.removeEventListener('close', cleanup);
      if (this.settingsDialog === dialog) this.settingsDialog = undefined;
      root.unmount();
      dialog.remove();
    };
    dialog.addEventListener('close', cleanup);
    doc.defaultView?.addEventListener('pagehide', cleanup);
    this.settingsDialog = dialog;
    root.render(<Settings />);
    dialog.showModal();
  };

  private call: HuddleCall | null = null;
  private readonly sharingAudio = createValueStore(false);
  private shareAudioTrack?: MediaStreamTrack;
  private shareAnchor?: { frame: string; x: number; y: number };
  private syncShareAudio() {
    const track = this.shareAudioTrack;
    if (track) track.enabled = this.config.shareAudio;
    this.sharingAudio.set(!!track && track.enabled && track.readyState === 'live');
  }
  private shareSource: ShareSource = 'window';
  private presentation: ReturnType<typeof createCallPresentation> | null = null;
  private unsubscribeCall: (() => void) | null = null;
  private reactDom: ReactDomClient | null = null;
  private prejoin: PrejoinSession | null = null;
  // The last press, so the popover can open under the Huddle button that was clicked.
  private lastPointer: { target: EventTarget | null; focus: Element | null; time: number } | null = null;
  // Picked from the popover's menu for the huddle that's starting.
  private huddleLayout: LayoutSetting | null = null;
  private skipPreviewFor: { channelId: string; time: number } | null = null;
  private previewFor: string | null = null;
  private otherDeviceFor: { channelId: string; time: number } | null = null;
  private readonly noiseSuppression = createValueStore<NoiseSuppression>('voiceFocus');
  private readonly huddleHistory = createHuddleHistory(
    () => history.state,
    ({ state, activeTab }) => {
      const { getStore, getThunkCreator } = this.api.redux;
      const push = getThunkCreator('pushHistoryEntryForWindow');
      if (push) getStore()?.dispatch(push({ windowId: 'main', activeTab, entry: state }));
    },
  );
  private readonly inlineLayout = createValueStore<InlineLayout>('page');
  // Which window the call is in right now (not the setting).
  private readonly callSurface = createValueStore<CallSurface>('slack');
  private readonly autoPipVisible = createValueStore(false);
  private readonly popoutMemory = createPopoutMemory(localStorage);
  private readonly canHover = () => matchMedia('(any-hover: hover)').matches;
  private readonly pipWindow = createPipWindow({
    storage: localStorage,
    startSize: () => pipStartSize(this.config.pipLayout, this.config.pipHoverControls && this.canHover()),
    float:
      this.api.loader === 'electron'
        ? (frameName, bounds, minimum) => this.api.main.call<boolean>('fitPip', frameName, bounds, minimum)
        : undefined,
  });
  private readonly railTab = createValueStore<RailTabState>('hidden');
  // Your background images, from plugin storage; they never leave this machine.
  private readonly backgrounds = createBackgroundLibrary(this.api.storage);
  private readonly backgroundImages = () => [...BACKGROUND_PRESETS, ...this.backgrounds.images.get()];
  // Services for the UI Slick puts into Slack's own components (rail tab, sidebar card).
  // A store, because those patches can render before start() has made them.
  private readonly slackUi = createValueStore<HuddleUiServices | null>(null);
  private unsubscribers: (() => void)[] = [];
  // Kept while the pane is closed, so the toolbar can count new replies.
  private readonly thread = createValueStore<HuddleThread | null>(null);
  private readonly sidebar = createValueStore<SidebarPage | null>(null);

  private readonly transcripts = createTranscriptStore();
  // Why Slack wouldn't transcribe for the Captions page; '' otherwise.
  private readonly transcriptionError = createValueStore('');
  private focusThreadComposer = false;
  private bursts = createValueStore<Burst[]>([]);
  private burstId = 0;
  private burstTimers = new Set<ReturnType<typeof setTimeout>>();
  private clearReactions() {
    this.burstTimers.forEach((timer) => clearTimeout(timer));
    this.burstTimers.clear();
    this.bursts.set([]);
  }
  private gifAllowed?: (state: unknown) => boolean;
  private allowGifs() {
    this.gifAllowed ??= this.api.getExport<(state: unknown) => boolean>(
      (e) =>
        typeof e === 'function' &&
        String(e).includes('allow_native_gif_picker') &&
        !String(e).includes('seen_gif_picker_admin_cta'),
    );
    const state = this.api.redux.getRawState();
    const channelId = this.call?.state.get().channelId;
    return (
      !!channelId &&
      !!state?.channels?.[channelId] &&
      !state.channels[channelId].is_ext_shared &&
      !!this.gifAllowed?.(state)
    );
  }
  private react = (userId: string, reaction: Reaction) => {
    if (!this.config.showReactions || (reaction.kind === 'gif' && (!this.config.showGifs || !this.allowGifs()))) return;
    const id = ++this.burstId;
    const name = memberDisplayName(this.api.members.getCachedMember(userId));
    const item = { ...reaction, userId, name, id, position: 17 + ((id * 41) % 66) };
    this.bursts.update((items) => [...items.slice(-9), item]);
    const timer = setTimeout(() => {
      this.bursts.update((items) => items.filter((burst) => burst.id !== id));
      this.burstTimers.delete(timer);
    }, 6000);
    this.burstTimers.add(timer);
    if (reaction.kind === 'emoji')
      void this.api.redux
        .dispatchThunk('playSoundOnReaction', { emoji: reaction.value, isEffect: false })
        .catch(() => {});
  };
  private findPicker = (): React.ComponentType<PickerProps> | null => {
    const parts = this.slackScopeParts();
    if (!parts) return null;
    const Scope = createSlackScope(parts);
    const Combined = this.api.getExport<any>(
      (e) =>
        e?.displayName === 'withKeyboardFocusContext(Component)' &&
        this.api.getValueSource(e).includes('p-emoji_and_gif_pickers_container'),
    );
    const Emoji = this.api.getExport<any>((e) => e?.displayName === 'Connect(auto-metrics(EmojiPicker))');
    const allowed = this.allowGifs();
    if (!Emoji && !Combined) return null;
    return function Picker({ view, send, close, gifs }) {
      const onEmoji = (_: unknown, value: string) => send({ kind: 'emoji', value });
      const props = {
        onClosed: close,
        hideAddEmojiButton: true,
        enableSkinTonePicker: true,
        showHandyReactions: true,
        onSkinToneChanged: () => {},
      };
      return (
        <Scope view={view}>
          {allowed && gifs && Combined ? (
            <Combined
              {...props}
              onEmojiSelected={onEmoji}
              onGifSelected={(_: unknown, gif: { originalGifUrl: string }) =>
                send({ kind: 'gif', value: gif.originalGifUrl })
              }
            />
          ) : (
            <Emoji {...props} onSelected={onEmoji} isHuddlesEmojiPicker />
          )}
        </Scope>
      );
    };
  };
  private loadThemes = async (roomId: string) => {
    if (!roomId || !this.config.showThemes || roomId !== this.call?.state.get().roomId) return;
    await this.api.redux.dispatchThunk('maybeFetchBackgrounds', { huddleId: roomId });
  };
  private readonly toasts = createToasts();
  private readonly someone = (userId: string) => {
    const member = this.api.members.getCachedMember(userId);
    return member ? memberDisplayName(member) : 'Someone';
  };
  private readonly warnShareAudio = (text: string) =>
    this.toasts.add({
      key: 'share-audio',
      kind: 'warning',
      text,
      action: {
        label: 'Share again',
        run: (ui) =>
          void ui
            .restartScreenShare()
            .catch((error: Error) =>
              this.toasts.add({ kind: 'error', text: `Couldn't share your screen: ${error.message}` }),
            ),
      },
    });
  private canMute = (userId: string) => {
    const m = this.api.members.getCachedMember(userId);
    return (
      !!m &&
      m.id === userId &&
      !m.isUnknown &&
      !m.isNonExistent &&
      !m.deleted &&
      !m.is_bot &&
      !m.is_restricted &&
      !m.is_ultra_restricted &&
      !m.is_stranger &&
      !m.is_external_guest
    );
  };
  private canvas: ReturnType<HuddleUiServices['getCanvas']> = null;
  private findCanvas() {
    if (this.canvas) return this.canvas;
    const parts = this.slackScopeParts();
    const Embed = this.api.getExport<
      React.ComponentType<{ entityId: string; inHuddle: boolean; hideHeaderImage: boolean }>
    >((e) => typeof e === 'function' && String(e).includes('quip-embed-preview') && String(e).includes('.entityId'));
    if (!parts || !Embed) return null;
    const Scope = createSlackScope(parts);
    this.canvas = ({ view, fileId }) => (
      <Scope view={view}>
        <Embed entityId={fileId} inHuddle hideHeaderImage />
      </Scope>
    );
    return this.canvas;
  }
  private slackThread: React.ComponentType<SlackThreadProps> | null = null;
  private profileHover: ProfileHover | null = null;

  start() {
    this.api.setStyle(CALL_WINDOW_CSS);

    const teams = () => candidateTeams(readLocalConfigTeams(), routeTeamId(location.pathname));
    const call = createHuddleCall({
      teams,
      createMedia: createMediaSession,
      prepareMedia,
      capture: async (limits, signal) => {
        const stream = await shareDisplay(
          limits,
          signal,
          this.api.loader === 'electron' ? this.api.main : undefined,
          this.config.shareAudio,
          this.warnShareAudio,
          (kind) => {
            this.shareSource = kind;
          },
          this.config,
          this.shareAnchor,
        );
        const track = stream.getAudioTracks()[0];
        if (track && !signal.aborted) {
          this.shareAudioTrack = track;
          this.syncShareAudio();
          const clear = () => {
            if (this.shareAudioTrack !== track) return;
            this.shareAudioTrack = undefined;
            this.syncShareAudio();
          };
          track.addEventListener('ended', clear, { once: true, signal });
          track.addEventListener(SHARE_AUDIO_LOST, clear, { once: true, signal });
          signal.addEventListener('abort', clear, { once: true });
        }
        return stream;
      },
      autoRejoin: () => this.config.autoRejoin,
      onCaptionsChosen: (on) => {
        if (this.config.captionsOnJoin !== on) void this.api.settings.set('captionsOnJoin', on);
      },
      onMeetingEnded: () => this.showMeetingEnded(),
      preferences: loadPreferences(localStorage),
      backgroundImages: this.backgroundImages,
      savePreferences: (preferences) => savePreferences(localStorage, preferences),
      allowMute: (userId) => this.config.allowMute && this.canMute(userId),
      onCameraFailed: (error) => {
        const failed = (reason: unknown) =>
          this.toasts.add({
            key: "Couldn't turn on the camera",
            kind: 'error',
            text: `Couldn't turn on the camera: ${(reason as Error).message}`,
            action: {
              label: 'Try again',
              run: () => {
                if (!call.state.get().cameraOn) void call.toggleCamera().catch(failed);
              },
            },
          });
        failed(error);
      },
      onKeyboardMute: this.playMuteSound,
      onReaction: this.react,
      onMutedBy: (userId) => {
        this.toasts.add({
          key: 'muted',
          kind: 'info',
          text: `${this.someone(userId)} muted you`,
          userIds: [userId],
          action: {
            label: 'Unmute',
            run: () => {
              if (call.state.get().muted) call.toggleMute();
            },
          },
        });
        this.playMuteSound(true);
      },
      onTranscript: (roomId, result) => this.transcripts.addResult(roomId, result),
    });
    this.call = call;
    for (const type of ['sh_room_leave', 'sh_room_update', 'ended_huddle_update']) {
      this.api.rtm.on(type, (event) => void call.roomEnded(event.room ?? event.huddle));
    }
    this.api.redux.patchThunk(
      'openModal',
      (original) =>
        (...args) =>
          call.state.get().rejoining && isHuddleEndModal(args[0]) ? () => undefined : original(...args),
    );
    this.huddleSettings.set({ ...this.config });
    call.setVideoStats(this.config.videoStats);
    void call.setAutoGain(this.config.autoGain);
    this.api.settings.panel(() => (
      <div className="sbh-customize">
        <span aria-hidden="true">
          <Icon name="settings" size={22} />
        </span>
        <p>Manage devices, effects and layouts in huddle settings.</p>
        <button
          type="button"
          className="c-button c-button--primary c-button--small"
          onClick={() => this.openSettings()}
        >
          Open huddle settings
        </button>
      </div>
    ));
    this.recordTranscript(call);
    this.unsubscribers.push(this.watchMuteKeys(window));
    if (this.api.loader === 'electron') {
      this.api.main.on('popoutBounds', this.popoutMemory.save);
      this.api.main.on('lock', () => {
        call.releaseMuteKey('cancel');
        if (this.config.autoLeave && isActiveCall(call.state.get().status)) void call.leave();
      });
      let releaseGlobal: ReturnType<HuddleCall['pressMuteKey']>;
      this.api.main.on('muteShortcut', (event) => {
        const { key, phase, time, label } = event as { key: string; phase: string; time: number; label?: string };
        if (!this.shortcutKey || key !== this.shortcutKey) return;
        if (phase === 'ready') this.shortcutStatus.set({ label });
        if (phase === 'unavailable') this.shortcutStatus.set({ error: label === 'wayland' ? 'wayland' : 'conflict' });
        // Native and DOM timestamps use different clocks. Only pair events from the same source.
        if (phase === 'down' || phase === 'tap') releaseGlobal = call.pressMuteKey(time);
        if (phase === 'up' || phase === 'tap' || phase === 'cancel') {
          releaseGlobal?.(phase === 'cancel' ? 'cancel' : time);
          releaseGlobal = undefined;
        }
      });
    }
    this.unsubscribers.push(this.backgrounds.images.subscribe(() => call.backgroundImagesChanged()));
    this.backgrounds
      .load()
      .catch((error) => console.warn('[slick] [Better Huddles] your background images could not be read:', error));
    if (takeOldNoiseSuppressionOff(localStorage) && this.config.noiseSuppression === 'voiceFocus')
      void this.api.settings.set('noiseSuppression', 'off');
    this.noiseSuppression.set(this.config.noiseSuppression);
    void call.setNoiseSuppression(this.noiseSuppression.get());
    this.watchPlacement(call);
    this.watchHistory();
    this.patchSlackChrome();
    this.patchJoinedState(call);
    document.addEventListener('contextmenu', (event) => this.previewOnRightClick(event), {
      capture: true,
      signal: this.api.signal,
    });
    window.addEventListener(
      'pointerdown',
      (event) => (this.lastPointer = { target: event.target, focus: document.activeElement, time: performance.now() }),
      { capture: true, signal: this.api.signal },
    );

    this.api.redux.patchThunk('startHuddleWithConfirmation', (original) => (...args: unknown[]) => {
      const [request, ...rest] = args;
      const asked = takeOverRequest(request);
      const forced = asked && this.previewFor === asked.channelId;
      this.previewFor = null;
      const skip = this.config.skipPreview && this.presentation && !forced ? asked : null;
      // Slack then calls startHuddle without the flag, so remember which huddle skips the popover.
      this.skipPreviewFor = skip && { channelId: skip.channelId, time: performance.now() };
      return original(skip ? withoutPreview(request) : request, ...rest);
    });

    this.api.redux.patchThunk(MULTI_DEVICE_THUNK, (original) => (...args: unknown[]) => {
      const thunk = original(...args);
      const request = multiDeviceRequest(args);
      if (!request || !this.presentation || !this.reactDom || typeof thunk !== 'function') return thunk;
      return new Proxy(thunk, {
        apply: () => {
          this.otherDeviceFor = { channelId: request.channelId, time: performance.now() };
          request.onConfirm({ isMultiDevice: true, overrideJoinPreview: false });
          return Promise.resolve();
        },
      });
    });

    for (const name of TAKEN_OVER_THUNKS) {
      this.api.redux.patchThunk(name, (original) => (...args: unknown[]) => {
        const thunk = original(...args);
        const request = thunkRequest(name, args);
        // Until the window can render (or for huddles we can't join), Slack keeps its own huddle.
        if (!request || !this.presentation || !this.reactDom || typeof thunk !== 'function') return thunk;
        // A proxy keeps whatever metadata Slack hangs on the thunk while replacing what it does.
        return new Proxy(thunk, {
          apply: () => {
            this.offerHuddle(request);
            return Promise.resolve();
          },
        });
      });
    }

    // Closing or reloading the tab hangs up, so Slack doesn't keep showing you in the huddle;
    // a reload then rejoins (huddleResume.ts).
    window.addEventListener(
      'pagehide',
      () => {
        this.unsubscribeCall?.();
        this.presentation?.dispose();
        saveHuddleForReload(call.state.get(), sessionStorage);
        void call.leave({ keepalive: true });
      },
      { signal: this.api.signal },
    );
    this.mountWindow()
      .then(() => this.presentation && this.resumeAfterReload(call, teams))
      .catch((error) =>
        console.error(
          '[slick] [Better Huddles] the call window could not be set up; Slack keeps its own huddles:',
          error,
        ),
      );
  }

  private shortcutKey = '';
  private focusedWindow: Window | null = null;
  private shortcutStatus = createValueStore<{ label?: string; error?: 'wayland' | 'conflict' }>({});
  private playMuteSound = (muted: boolean) => {
    if (muted ? this.config.muteSound : this.config.unmuteSound)
      void this.api.redux.dispatchThunk(muted ? 'playSoundOnMicMute' : 'playSoundOnMicUnmute', {}).catch(() => {});
  };
  private syncShortcut(connected: boolean) {
    if (this.api.loader !== 'electron') return;
    // Keep one portal session across focus changes so Linux doesn't prompt on every blur.
    const register = navigator.platform.startsWith('Linux') || !this.focusedWindow;
    const key = connected && this.config.globalMute && register ? this.config.muteShortcut : '';
    if (this.shortcutKey === key) return;
    this.shortcutKey = key;
    if (!connected || key) this.shortcutStatus.set({});
    void this.api.main
      .call<boolean>('muteShortcut', key)
      .catch(() => false)
      .then((ok) => {
        if (!ok && key && key === this.shortcutKey) this.shortcutStatus.set({ error: 'conflict' });
      });
  }
  private watchMuteKeys(target: Window) {
    const mac = navigator.platform.startsWith('Mac');
    let releaseLocal: ReturnType<HuddleCall['pressMuteKey']>;
    const down = (event: KeyboardEvent) => {
      if (!event.shiftKey || this.call?.state.get().status !== 'connected') return;
      if (!isMuteShortcut(event, this.config.muteShortcut, mac)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (this.focusedWindow !== target) focus();
      const release = this.call.pressMuteKey(event.timeStamp);
      if (release) releaseLocal = release;
      // macOS can omit Space/M keyup while Command remains down.
      if (release && mac && event.metaKey && this.api.loader === 'electron') {
        void this.api.main
          .call<boolean>('waitForMuteKeyRelease', this.config.muteShortcut)
          .then((released) => {
            if (released && !target.closed) release(target.performance.now());
          })
          .catch(() => {});
      }
    };
    const up = (event: KeyboardEvent) => {
      if (this.focusedWindow === target && releasesMuteShortcut(event, this.config.muteShortcut, mac))
        releaseLocal?.(event.timeStamp);
    };
    const focus = () => {
      if (this.focusedWindow !== target && !navigator.platform.startsWith('Linux')) this.call?.releaseMuteKey('cancel');
      this.focusedWindow = target;
      this.syncShortcut(this.call?.state.get().status === 'connected');
    };
    const blur = () => {
      releaseLocal?.('cancel');
      releaseLocal = undefined;
      if (this.focusedWindow !== target) return;
      this.focusedWindow = null;
      this.syncShortcut(this.call?.state.get().status === 'connected');
    };
    target.addEventListener('keydown', down, true);
    target.addEventListener('keyup', up, true);
    target.addEventListener('focus', focus);
    target.addEventListener('blur', blur);
    if (target.document.hasFocus()) focus();
    return () => {
      target.removeEventListener('keydown', down, true);
      target.removeEventListener('keyup', up, true);
      target.removeEventListener('focus', focus);
      target.removeEventListener('blur', blur);
      blur();
    };
  }
  onSettingsChange(changed: string[]) {
    if (changed.includes('shareAudio')) {
      this.syncShareAudio();
      if (this.config.shareAudio && this.call?.state.get().screenSharing && !this.sharingAudio.get())
        this.warnShareAudio('To share audio, share again and choose a source with audio.');
    }
    if (changed.includes('muteShortcut') || changed.includes('globalMute')) {
      this.call?.releaseMuteKey('cancel');
      this.shortcutStatus.set({});
    }
    if (changed.includes('pipLayout')) this.pipWindow.resetSize();
    if (changed.includes('autoPip')) this.syncAutoPip();
    if (changed.includes('allowDrawing'))
      this.call?.annotations.host(
        this.config.allowDrawing,
        this.shareSource === 'screen' ? 'desktop:screen' : 'desktop:window',
      );
    if (changed.includes('autoRejoin') && !this.config.autoRejoin && this.call?.state.get().rejoining)
      void this.call.leave();
    this.syncShortcut(this.call?.state.get().status === 'connected');
    this.huddleSettings.set({ ...this.config });
    if (changed.includes('showThemes') && this.config.showThemes)
      void this.loadThemes(this.call?.state.get().roomId ?? '').catch(() => {});
    if (changed.includes('showReactions') || changed.includes('showGifs')) this.clearReactions();
    if (changed.includes('videoStats')) this.call?.setVideoStats(this.config.videoStats);
    if (changed.includes('autoGain'))
      this.call?.setAutoGain(this.config.autoGain)?.catch((error) => this.call?.log.add('warn', String(error)));
    this.noiseSuppression.set(this.config.noiseSuppression);
    if (changed.includes('noiseSuppression'))
      this.call
        ?.setNoiseSuppression(this.noiseSuppression.get())
        .catch((error) => console.warn('[slick] [Better Huddles] switching noise suppression failed:', error));
  }

  async stop() {
    this.toasts.clear();
    this.clearReactions();
    this.call?.releaseMuteKey('cancel');
    this.focusedWindow = null;
    this.syncShortcut(false);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.settingsDialog?.close();
    this.slackUi.set(null);
    this.huddleHistory.reset();
    this.railTab.set('hidden');
    this.prejoin?.close();
    this.huddleLayout = null;
    this.unsubscribeCall?.();
    this.unsubscribeCall = null;
    this.presentation?.dispose();
    this.presentation = null;
    this.thread.set(null);
    this.sidebar.set(null);
    const call = this.call;
    this.call = null;
    try {
      await call?.close();
    } catch (error) {
      console.warn('[slick] [Better Huddles] leaving the huddle on stop failed:', error);
    }
  }

  /** Writes what happens in each huddle into its transcript, and keeps it transcribed while the Captions page is open. */
  private recordTranscript(call: HuddleCall) {
    let previous: CallState = call.state.get();
    let pageWants = false;
    const syncPage = () => {
      const wants = this.sidebar.get() === 'captions' && call.state.get().status === 'connected';
      if (wants === pageWants) return;
      pageWants = wants;
      if (wants) this.transcriptionError.set('');
      call.setTranscriptionWanted('page', wants).catch((error) => {
        if (wants) this.transcriptionError.set((error as Error).message);
        console.warn('[slick] [Better Huddles] transcription for the Captions page failed:', error);
      });
    };
    let captionsOn = false;
    let captionsTimer: ReturnType<typeof setTimeout> | undefined;
    let captionsChangedAt = 0;
    const announceCaptions = () => {
      captionsTimer = undefined;
      const state = call.state.get();
      const change = captionsChange(captionsOn, state);
      if (!change) return;
      captionsOn = state.transcribing;
      this.transcripts.addEvents(state.roomId, [change], captionsChangedAt);
    };
    const onCall = () => {
      const next = call.state.get();
      if (next === previous) return;
      const joined =
        next.status === 'connected' && (previous.status !== 'connected' || previous.roomId !== next.roomId);
      if (next.status !== previous.status) this.syncShortcut(next.status === 'connected');
      const cue = joined
        ? 'YouJoin'
        : previous.status !== 'connected'
          ? ''
          : next.status !== 'connected'
            ? 'YouLeft'
            : headcount(next) > headcount(previous)
              ? 'UserJoin'
              : headcount(next) < headcount(previous)
                ? 'UserLeft'
                : '';
      if (cue && !next.rejoining && !previous.rejoining)
        void this.api.redux.dispatchThunk('playSoundOn' + cue, {}).catch(() => {});
      if (next.status !== previous.status) this.clearReactions();
      this.updateToasts(previous, next);
      if (joined && next.roomId) {
        void this.loadThemes(next.roomId).catch(() => {});
        this.transcripts.start(next.roomId, next.channelId);
        if (this.config.captionsOnJoin && !next.captionsOn)
          void Promise.resolve()
            .then(() => {
              if (call.state.get().connectedAt === next.connectedAt && !call.state.get().captionsOn)
                return call.toggleCaptions();
            })
            .catch((error) => this.transcriptionError.set(String(error)));
        captionsOn = false;
      }
      const events = callEvents(previous, next, Date.now());
      if (events.length) this.transcripts.addEvents(next.roomId || previous.roomId, events);
      if (next.status === 'connected' && !joined) this.announcePeople(events, previous, next);
      if (next.status === 'connected' && next.transcribing !== previous.transcribing && !captionsTimer) {
        captionsChangedAt = Date.now();
        captionsTimer = setTimeout(announceCaptions, CAPTIONS_SETTLE_MS);
      }
      if (next.status !== 'connected' && previous.status === 'connected') this.transcripts.start('', '');
      previous = next;
      syncPage();
    };
    this.unsubscribers.push(call.state.subscribe(onCall), this.sidebar.subscribe(syncPage), () =>
      clearTimeout(captionsTimer),
    );
  }

  private announcePeople(events: CallEvent[], previous: CallState, next: CallState) {
    // Coming back from a lost connection repeats who's here.
    if (next.reconnecting || previous.reconnecting) return;
    for (const { type, userId } of events) {
      if (type !== 'hand-raised' && type !== 'joined' && type !== 'left') continue;
      if (userId === next.localUserId || (type !== 'hand-raised' && headcount(next) > QUIET_ABOVE)) continue;
      const add = () => {
        const now = this.call?.state.get();
        if (now?.status === 'connected' && now.roomId === next.roomId)
          addPresence(this.toasts, type, userId, this.someone);
      };
      // Someone new to you needs their name fetched first.
      this.api.members.getMember(userId).then(add, add);
    }
  }

  private updateToasts(previous: CallState, next: CallState) {
    const { toasts } = this;
    if (next.status !== 'connected') {
      if (previous.status === 'connected') toasts.clear();
      return;
    }
    if (!next.muted) toasts.remove('muted');
    if (next.cameraOn) toasts.remove("Couldn't turn on the camera");
    if (previous.screenSharing && !next.screenSharing) toasts.remove('share-audio');
    const micHint = previous.status === 'connected' ? previous.micHint : '';
    if (!next.micHint) toasts.remove('mic');
    else if (next.micHint !== micHint)
      toasts.add({
        key: 'mic',
        kind: 'warning',
        icon: 'mic-off',
        text: next.micHint,
        action: { label: 'Audio settings', run: (ui) => ui.openSettings('Audio') },
      });
    const silent = next.audioStalled && !next.micHint;
    if (!silent) toasts.remove('audio');
    else if (!previous.audioStalled || previous.micHint)
      toasts.add({
        key: 'audio',
        kind: 'error',
        icon: 'mic-off',
        text: 'Your audio stopped working. Others can’t hear you.',
        action: { label: 'Rejoin', run: () => void this.call?.rejoin() },
        ms: Infinity,
      });
    if (next.reconnecting === previous.reconnecting) return;
    if (next.reconnecting)
      toasts.add({
        key: 'connection',
        kind: 'warning',
        icon: 'wifi-off',
        text: 'Reconnecting…',
        where: 'window',
        ms: Infinity,
      });
    else toasts.add({ key: 'connection', kind: 'success', text: 'Reconnected', quiet: true, ms: 2500 });
  }

  private placement() {
    return {
      status: this.call?.state.get().status ?? 'idle',
      surface: this.callSurface.get(),
      inlineLayout: this.inlineLayout.get(),
    } as const;
  }

  private showMeetingEnded() {
    const open = this.api.getExport<any>(
      (e) =>
        typeof e === 'function' &&
        e.isThunkCreator &&
        this.api.getValueSource(e).includes('p-huddle_error_modal__overlay'),
    );
    if (open) this.api.redux.getStore()?.dispatch(open({ errorCode: 'ChimeMeetingEnded', isJoinError: false }));
  }

  private watchPlacement(call: HuddleCall) {
    const update = () => {
      const placement = this.placement();
      const next = railTabState(placement);
      if (next === 'hidden' || placement.surface !== 'slack') this.huddleHistory.reset();
      if (next !== this.railTab.get()) this.railTab.set(next);
    };
    for (const store of [call.state, this.callSurface, this.inlineLayout])
      this.unsubscribers.push(store.subscribe(update));
    update();
  }

  private watchHistory() {
    const pages = this.huddleHistory;
    const { railTab, callSurface } = this;
    // Slack memoizes the arrows against its client store, which doesn't change when a call ends.
    this.api.patchComponent('HistoryButtons', (Original) => (props) => {
      const active = React.useSyncExternalStore(railTab.subscribe, railTab.get) !== 'hidden';
      const surface = React.useSyncExternalStore(callSurface.subscribe, callSurface.get);
      return <Original key={active && surface === 'slack' ? 'inline' : 'slack'} {...props} />;
    });
    for (const [name, delta] of [
      ['isBackDisabledForMainWindow', 1],
      ['isForwardDisabledForMainWindow', -1],
    ] as const) {
      this.api.patchExport(
        name,
        (original) => (state) => original(state) && !pages.canStep(state?.mainWindowHistory?.main, delta),
      );
    }
    this.api.redux.patchThunk('shouldReplaceHistory', (original) => (...args) => {
      const nav = args[0];
      if (nav?.windowId !== 'main' || nav.navigateInPlace || !pages.isPage()) return original(...args);
      this.leaveCall();
      return () => false;
    });
    this.api.redux.patchThunk(
      'maybePreventHistoryOnPopState',
      (original) =>
        (...args: unknown[]) =>
          pages.keepStep(this.railTab.get() === 'selected') ? () => false : original(...args),
    );
    window.addEventListener(
      'popstate',
      () => {
        const { status, surface } = this.placement();
        if (surface !== 'slack' || !isActiveCall(status)) return;
        if (pages.isPage()) this.inlineLayout.set('page');
        else this.leaveCall();
      },
      { signal: this.api.signal },
    );
  }

  private recordPage() {
    if (this.railTab.get() !== 'selected') return;
    try {
      this.huddleHistory.open(this.api.redux.getRawState()?.selfTeamIds?.teamId);
    } catch (error) {
      console.warn('[slick] [Better Huddles] Could not add this huddle to navigation history.', error);
    }
  }

  /** A starting huddle goes where the popover's menu or "Open huddles as" says. */
  private showForLayout() {
    const { surface, inlineLayout } = placementForLayout(this.huddleLayout ?? this.config.layout);
    this.inlineLayout.set(inlineLayout);
    this.presentation?.show(surface);
    this.recordPage();
  }

  /** The full call over Slack's content area, or its own window (popped out or picture in picture) brought forward. */
  private openCall = () => {
    if (!this.call || !isActiveCall(this.call.state.get().status)) return;
    this.inlineLayout.set('page');
    this.presentation?.restore();
    this.recordPage();
  };

  private openHuddleTab = () => {
    if (!this.call || !isActiveCall(this.call.state.get().status)) return;
    this.inlineLayout.set('page');
    this.presentation?.showInSlack();
    this.recordPage();
  };

  private openFullCall = () => {
    if (!this.call || !isActiveCall(this.call.state.get().status)) return;
    const fromPip = this.callSurface.get() === 'pip' || this.autoPipVisible.get();
    this.inlineLayout.set('page');
    this.presentation?.restoreFull();
    this.recordPage();
    if (fromPip && this.callSurface.get() === 'slack') this.focusSlack();
  };

  /** From the call's own buttons: the next huddle opens where this one goes. */
  private moveCall = (surface: CallSurface) => {
    const from = this.callSurface.get();
    const inlineLayout: InlineLayout = surface === 'slack' ? 'page' : this.inlineLayout.get();
    this.inlineLayout.set(inlineLayout);
    this.presentation?.show(surface);
    this.recordPage();
    // Asked for the call in Slack: bring Slack forward too (closing a window on its own never does).
    if (surface === 'slack' && from !== 'slack') window.focus();
    void this.api.settings.set('layout', layoutForPlacement({ surface, inlineLayout }));
  };

  /** Another rail tab or conversation was picked: the full call steps aside for the sidebar card. */
  private leaveCall = () => {
    const next = layoutAfterLeaving(this.placement());
    if (next !== this.inlineLayout.get()) this.inlineLayout.set(next);
  };

  /**
   * Slack's own client isn't in the huddle, so it says "Joined on another device".
   * Its buttons are told otherwise for the huddle we're in, and their Leave hangs up ours.
   */
  private patchJoinedState(call: HuddleCall) {
    const joinedChannel = () => {
      const { status, channelId } = call.state.get();
      return isActiveCall(status) ? channelId : '';
    };
    const useJoinedChannel = () => React.useSyncExternalStore(call.state.subscribe, joinedChannel);
    const leave = (event: React.SyntheticEvent) => {
      event.preventDefault();
      event.stopPropagation();
      void call.leave();
    };

    // Hands the channel header's Huddle button (a render function, not a component) what it shows.
    this.api.patchComponent<{ channel?: { id?: string }; children: (trigger: object) => React.ReactNode }>(
      'HuddleTrigger',
      (Original) => (props) => {
        const joined = useJoinedChannel();
        if (!joined || props.channel?.id !== joined || typeof props.children !== 'function')
          return <Original {...props} />;
        const render = props.children;
        return (
          <Original {...props}>{(trigger: object) => render({ ...trigger, isUserOnAnotherDevice: false })}</Original>
        );
      },
    );
    // Its Leave only stops Slack's own huddle, so clicks on it are taken first.
    this.api.patchComponent<{ channel?: { id?: string }; isUserInHuddle?: boolean; isUserOnAnotherDevice?: boolean }>(
      'LiveHuddleButton',
      (Original) => (props) => {
        const joined = useJoinedChannel();
        if (!joined || props.channel?.id !== joined) return <Original {...props} />;
        return (
          <span style={{ display: 'contents' }} onClickCapture={leave}>
            <Original {...props} isUserInHuddle isUserOnAnotherDevice={false} />
          </span>
        );
      },
    );
    for (const name of [STOP_THUNK, ...TOGGLE_THUNKS]) {
      this.api.redux.patchThunk(name, (original) => (...args: unknown[]) => {
        const thunk = original(...args);
        if (!joinedChannel() || typeof thunk !== 'function') return thunk;
        return new Proxy(thunk, { apply: () => call.leave() });
      });
    }
  }

  /** The Huddle rail tab, the sidebar card, and Control-H. */
  private patchSlackChrome() {
    const { openCall, leaveCall, railTab, huddleSettings } = this;
    const showHuddleTab = () => huddleSettings.get().showHuddleTab;
    this.api.patchComponent<{ tabs: RailTab[]; currentTabId?: string }>('Tabs', (Original) => (props) => {
      const state = React.useSyncExternalStore(railTab.subscribe, railTab.get);
      const visible = React.useSyncExternalStore(huddleSettings.subscribe, showHuddleTab);
      const rail = isRailTabs(props.tabs);
      const slackTab = props.currentTabId;
      const previous = React.useRef(slackTab);
      React.useEffect(() => {
        if (!rail || previous.current === slackTab) return;
        previous.current = slackTab;
        if (!this.huddleHistory.isPage()) leaveCall();
      }, [rail, slackTab]);
      if (!rail || state === 'hidden') return <Original {...props} />;
      const huddleTab: RailTab & Record<string, unknown> = {
        id: HUDDLE_TAB_ID,
        title: <RailTabTitle />,
        'aria-label': 'Huddle',
        'data-qa': 'tab_rail_slick_huddle_button',
        className: 'p-tab_rail__button',
        onClick: this.openHuddleTab,
      };
      return (
        <Original
          {...props}
          tabs={withHuddleTab(props.tabs, visible ? huddleTab : null, state, leaveCall)}
          currentTabId={visible && state === 'selected' ? HUDDLE_TAB_ID : props.currentTabId}
        />
      );
    });
    // Slack's own huddle card renders here (inside a container that's hidden without a Slack huddle).
    this.api.patchComponent('HuddleWorkspace', (Original) => (props) => {
      const services = React.useSyncExternalStore(this.slackUi.subscribe, this.slackUi.get);
      if (!services) return <Original {...props} />;
      const Provider = huddleUiContext().Provider;
      return (
        <>
          <Original {...props} />
          <Provider value={services}>
            <SidebarDock />
          </Provider>
        </>
      );
    });
    // Rendered with the conversation on screen, so jumping elsewhere (Command-K…) also tucks the call away.
    this.api.patchComponent<{ primaryView?: string }>('XWSHuddleSidebarFooter', (Original) => (props) => {
      const previous = React.useRef(props.primaryView);
      React.useEffect(() => {
        if (previous.current === props.primaryView) return;
        previous.current = props.primaryView;
        if (!this.huddleHistory.isPage()) leaveCall();
      }, [props.primaryView]);
      return <Original {...props} />;
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (!isHuddleShortcut(event) || !this.call || !isActiveCall(this.call.state.get().status)) return;
        // Control-H deletes backwards in macOS text fields; during a huddle it opens the call instead.
        event.preventDefault();
        event.stopPropagation();
        openCall();
      },
      { capture: true, signal: this.api.signal },
    );
  }

  /** The pre-join popover, under the Huddle button that was clicked, or centered. */
  private offerHuddle({ channelId, muted }: TakeOverRequest) {
    const { call, reactDom } = this;
    if (!call || !reactDom) return;
    const current = call.state.get();
    const fresh = (noted: { channelId: string; time: number } | null) =>
      noted?.channelId === channelId && performance.now() - noted.time < SKIP_PREVIEW_MS;
    const skip = fresh(this.skipPreviewFor);
    const otherDevice = fresh(this.otherDeviceFor);
    this.skipPreviewFor = null;
    this.otherDeviceFor = null;
    if (isActiveCall(current.status) && current.channelId === channelId) return this.openCall();
    if (skip) {
      this.prejoin?.close();
      this.huddleLayout = null;
      this.showForLayout();
      void call.join(channelId, {
        muted: muted || this.mutedByDefault(),
        cameraOn: this.config.cameraOnJoin,
        multiDevice: otherDevice,
      });
      return;
    }
    const open = this.prejoin;
    open?.close();
    // A second press of the same Huddle button closes it.
    if (open?.channelId === channelId) return;

    const recent = this.lastPointer && performance.now() - this.lastPointer.time < 2000 ? this.lastPointer : null;
    const clicked = recent?.target instanceof Element ? recent.target.closest(HEADER_BUTTON) : null;
    const headerButton =
      [...document.querySelectorAll(HEADER_BUTTON)].find((button) => button.getBoundingClientRect().width > 0) ?? null;
    const anchor = pickAnchor({ clicked, headerButton, viewChannelId: routeChannelId(location.pathname), channelId });
    // A click on the Huddle button moved focus onto it; Escape goes back to where it was before.
    const restoreFocus = clicked && recent ? recent.focus : document.activeElement;

    const { members, channels, redux } = this.api;
    const selfId = members.getCurrentMemberId() ?? '';
    const host = document.createElement('div');
    host.className = 'sbh-prejoin-host';
    document.body.append(host);
    const root = reactDom.createRoot(host);
    const session: PrejoinSession = {
      channelId,
      otherDevice,
      close: () => {
        if (this.prejoin !== session) return;
        this.prejoin = null;
        root.unmount();
        host.remove();
      },
    };
    this.prejoin = session;
    const preferences = call.preferences.get();
    root.render(
      <PrejoinPopover
        conversation={conversationLabel(channels.getCachedChannel(channelId), (userId) => {
          const member = members.getCachedMember(userId);
          return member ? memberDisplayName(member) : undefined;
        })}
        selfId={selfId}
        largeChannel={
          this.api.redux.getRawState()?.membershipCounts?.[channelId]?.counts?.member_count > 150 &&
          this.api.redux.getRawState()?.userPrefs?.huddles_show_shouty_rooster === false
        }
        cameraOn={this.config.cameraOnJoin}
        mirror={this.config.mirrorPreview}
        muted={muted || this.mutedByDefault()}
        otherDevice={otherDevice}
        defaultLayout={this.config.layout as LayoutSetting}
        audioInputId={preferences.audioInputId}
        audioOutputId={preferences.audioOutputId}
        videoInputId={preferences.videoInputId}
        videoPlan={(videoInputId) => videoPlan({ ...call.preferences.get(), videoInputId }, this.backgroundImages())}
        useParticipants={() => {
          const key = redux.useReduxState((state) => huddleParticipantKey(state, channelId, selfId)) ?? '';
          return React.useMemo(() => (key ? key.split(',') : []), [key]);
        }}
        useMember={members.useMember}
        onOpenProfile={(userId) => {
          session.close();
          this.openProfile(userId);
        }}
        anchor={anchor}
        onStart={(choice) => this.startFromPrejoin(session, choice)}
        onCancel={(refocus) => {
          session.close();
          if (refocus && restoreFocus instanceof HTMLElement && restoreFocus.isConnected) restoreFocus.focus();
        }}
      />,
    );
  }

  /** Runs inside the Start click, so a new window or picture in picture can open. */
  private startFromPrejoin(session: PrejoinSession, choice: PrejoinChoice) {
    const call = this.call;
    if (!call || this.prejoin !== session) return;
    // Unmounting stops the preview's microphone and camera before the call opens them.
    session.close();
    call.setDevicePreferences({
      audioInputId: choice.audioInputId,
      audioOutputId: choice.audioOutputId,
      videoInputId: choice.videoInputId,
    });
    this.huddleLayout = choice.layout;
    this.showForLayout();
    void call.join(session.channelId, {
      muted: choice.muted,
      cameraOn: choice.cameraOn,
      multiDevice: !choice.switchDevice && session.otherDevice,
    });
  }

  private mutedByDefault(): boolean {
    return this.api.redux.getRawState()?.userPrefs?.huddles_mute_by_default === true;
  }

  private async resumeAfterReload(call: HuddleCall, teams: () => ReturnType<typeof candidateTeams>) {
    const outcome = await resumeHuddleAfterReload({
      storage: sessionStorage,
      roomInfo: async (roomId) =>
        (await callWithFallback<{ room?: unknown }>(teams(), 'screenhero.rooms.info', { room: roomId })).result.room,
      join: call.join,
    });
    if (outcome === 'ended') console.info('[slick] [Better Huddles] the huddle ended while the page was reloading');
  }

  private syncAutoPip() {
    const state = this.call?.state.get();
    const desktop = this.api.loader === 'electron' && state?.status === 'connected';
    this.presentation?.setAutoPip(desktop && this.config.autoPip, desktop && state.screenSharing);
  }

  private async mountWindow() {
    const reactDom = await this.api.waitForExport<ReactDomClient>(isReactDomClient);
    this.reactDom = reactDom;
    if (!document.body)
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    if (!this.api.isActive() || !this.call) return;
    const call = this.call;
    const focusPip =
      this.api.loader === 'electron'
        ? (frameName: string) => {
            this.api.main.call('focusPip', frameName).catch((error) => {
              console.warn('[slick] [Better Huddles] Could not focus picture in picture.', error);
            });
          }
        : undefined;
    this.presentation = createCallPresentation({
      focusPip,
      document,
      open: (surface, automatic) =>
        surface === 'pip'
          ? this.pipWindow.open(
              window,
              (automatic ? AUTO_PIP_FRAME_PREFIX : PIP_FRAME_PREFIX) + routeTeamId(location.pathname),
            )
          : window.open(
              'about:blank',
              `slick-huddle-${routeTeamId(location.pathname) ?? 'default'}`,
              `popup=yes,${this.popoutMemory.features()},minWidth=360,minHeight=320,resizable=yes,slick-titlebar=inline`,
            ),
      mount: (doc, surface, automatic) => {
        const detached = surface !== 'slack';
        const stopKeys = detached && doc.defaultView ? this.watchMuteKeys(doc.defaultView) : undefined;
        const stopWatching =
          surface === 'popout' && this.api.loader !== 'electron' && doc.defaultView
            ? this.popoutMemory.watch(doc.defaultView)
            : undefined;
        const restore = detached ? prepareCallDocument(document, doc) : () => {};
        const enableKeyboard = (event: Event) => {
          const view = doc.defaultView;
          if (!view || doc.hasFocus() || !(event.target instanceof view.Element)) return;
          if (
            event.target.closest(
              'dialog[open], .sbh-toolbar-picker:popover-open, .sbh-menu, [aria-haspopup="menu"][aria-expanded="false"]',
            )
          )
            focusPip?.(view.name);
        };
        if (surface === 'pip' && focusPip) {
          doc.addEventListener('pointerdown', enableKeyboard, true);
          doc.addEventListener('toggle', enableKeyboard, true);
        }
        const host = doc.createElement('div');
        host.className = 'sbh-host';
        // Slack's react-modal hides this from screen readers while a menu or dialog is open in the window.
        if (detached) host.dataset.reactroot = '';
        const macDesktop = this.api.loader === 'electron' && navigator.platform.startsWith('Mac');
        host.dataset.macDesktop = String(surface === 'popout' && macDesktop);
        // The desktop half makes this window transparent on macOS, so the card's corners can be round.
        if (surface === 'pip' && macDesktop) doc.documentElement.classList.add('sbh-pip-document');
        doc.body.append(host);
        const root = reactDom.createRoot(host);
        const Provider = huddleUiContext().Provider;
        root.render(
          <Provider value={this.services(call, doc, surface, automatic)}>
            {automatic ? <CallWindow /> : <CallApp />}
          </Provider>,
        );
        return () => {
          stopKeys?.();
          stopWatching?.();
          doc.removeEventListener('pointerdown', enableKeyboard, true);
          doc.removeEventListener('toggle', enableKeyboard, true);
          restore();
          root.unmount();
          host.remove();
        };
      },
      // Closing the window never leaves the huddle, and never pulls Slack forward.
      onClose: () => this.inlineLayout.set(PLACEMENT_AFTER_CLOSE.inlineLayout),
      onBlocked: () => {
        this.inlineLayout.set('page');
        console.warn(
          '[slick] [Better Huddles] Allow pop-ups to open the huddle in its own window; showing it inside Slack.',
        );
      },
      onSurfaceChange: (surface) => this.callSurface.set(surface),
      onAutoPipChange: this.autoPipVisible.set,
      onRestorePopout: (frameName) => {
        if (this.api.loader !== 'electron') return;
        // window.focus() alone can leave Slack in front after the floating window closes.
        this.api.main.call('focusHuddle', frameName).catch((error) => {
          console.warn('[slick] [Better Huddles] Could not focus the huddle window.', error);
        });
      },
    });
    this.slackUi.set(this.services(call, document, 'slack'));
    this.presentation.show('slack');
    if (this.api.loader === 'electron' && /^(Mac|Win)/.test(navigator.platform)) {
      const stop = installShareOverlay(call, this.api.main, () =>
        this.toasts.add({ kind: 'info', text: 'Drawing is only available in the huddle window' }),
      );
      this.api.signal.addEventListener('abort', stop, { once: true });
    }
    this.api.signal.addEventListener('abort', () => this.presentation?.dispose(), { once: true });
    let previous = call.state.get();
    this.unsubscribeCall = call.state.subscribe(() => {
      const next = call.state.get();
      const before = previous;
      previous = next;
      if (next.status !== before.status || next.screenSharing !== before.screenSharing) this.syncAutoPip();
      if (next.screenSharing && !before.screenSharing && this.config.allowDrawing)
        call.annotations.host(true, this.shareSource === 'screen' ? 'desktop:screen' : 'desktop:window');
      if (next.rejoining) return;
      const { status, roomId } = next;
      const thread = this.thread.get();
      if (thread && before.rejoining && status === 'connected') this.thread.set({ ...thread, roomId });
      else if (thread && (status !== 'connected' || thread.roomId !== roomId)) this.thread.set(null);
      const page = this.sidebar.get();
      if (page && (status !== 'connected' || (page === 'chat' && !this.thread.get()))) this.sidebar.set(null);
      if (status === 'idle') this.presentation?.show('slack');
      else if (before.status === 'idle') {
        this.showForLayout();
        this.huddleLayout = null;
      }
      // The failure notice and its log don't fit the card.
      else if (status === 'failed' && this.callSurface.get() === 'pip') {
        this.inlineLayout.set('page');
        this.presentation?.show('slack');
      }
    });
  }

  /** What Slack's own components need to render outside Slack's React tree. */
  private slackScopeParts(): SlackScopeParts | null {
    const Provider = this.api.getExport<any>(isChildWindowProvider);
    const Modals = this.api.getExport<any>(isModalContainer);
    const Clipboard = this.api.getExport<any>(isClipboardHandler);
    const WindowContext = this.api.getExport<any>(isWindowContext);
    if (!Provider || !Modals || !WindowContext) return null;
    return {
      Provider,
      Modals,
      Clipboard,
      WindowContext,
      teamId: () => this.api.redux.getRawState()?.selfTeamIds?.teamId,
    };
  }

  /** Slack's thread pane, once its chunk has loaded; until then threads open in Slack itself. */
  private findSlackThread() {
    if (this.slackThread) return this.slackThread;
    const parts = this.slackScopeParts();
    const Thread = this.api.getExport<any>(isThreadPane(this.api.getValueSource));
    if (!parts || !Thread) return null;
    this.slackThread = createSlackThread({ ...parts, Thread });
    return this.slackThread;
  }

  /** With the preview skipped, right-clicking a Huddle or Join button still shows it. */
  private previewOnRightClick(event: MouseEvent) {
    if (!this.config.skipPreview || !this.presentation) return;
    const button = event.target instanceof Element ? event.target.closest(JOIN_BUTTONS) : null;
    const channelId = button && this.channelOf(button);
    if (!channelId) return;
    event.preventDefault();
    event.stopPropagation();
    this.previewFor = channelId;
    this.api.redux
      .dispatchThunk('startHuddleWithConfirmation', { channelId, entryPoint: 'channel_header_huddle_button' })
      .catch((error: unknown) => console.warn('[slick] [Better Huddles] showing the huddle preview failed:', error));
  }

  private channelOf(element: Element): string | null {
    let fiber = this.api.getFiberFromNode(element);
    for (let hops = 0; fiber && hops < FIBER_HOPS; hops++, fiber = fiber.return) {
      const props = fiber.memoizedProps as { channelId?: unknown; channel?: { id?: unknown } } | null;
      const id = props?.channelId ?? props?.channel?.id;
      if (typeof id === 'string' && id) return id;
    }
    return null;
  }

  /** Slack's hover card for people, as its messages show it. */
  private findProfileHover() {
    if (this.profileHover) return this.profileHover;
    const parts = this.slackScopeParts();
    const Trigger = this.api.getComponent<{ memberId: string; children: React.ReactNode }>('ProfileHoverTrigger');
    if (!parts || !Trigger) return null;
    this.profileHover = { Scope: createSlackScope(parts), Trigger };
    return this.profileHover;
  }

  /** Slack's own window, brought forward even from the call's window or picture in picture. */
  private openProfile(userId: string) {
    this.api.redux
      .dispatchThunk('openProfile', { memberId: userId })
      .catch((error: unknown) => console.warn('[slick] [Better Huddles] opening a profile failed:', error));
  }

  private focusSlack() {
    if (this.api.loader !== 'electron') return window.focus();
    this.api.main.call('focusSlack').catch(() => window.focus());
  }

  private services(call: HuddleCall, doc: Document, surface: CallSurface, automaticPip = false): HuddleUiServices {
    const { members, channels } = this.api;
    const shareScreen = async (restart = false) => {
      const rect = doc.activeElement?.getBoundingClientRect();
      const view = doc.defaultView;
      this.shareAnchor = view && rect ? { frame: view.name, x: rect.left + rect.width / 2, y: rect.top } : undefined;
      try {
        if (restart && call.state.get().screenSharing) await call.toggleScreenShare();
        await call.toggleScreenShare();
      } catch (error) {
        if (!(error instanceof ShareCancelled)) throw error;
      }
    };
    const nameOf = (userId: string) => {
      const member = members.getCachedMember(userId);
      return member ? memberDisplayName(member) : undefined;
    };
    // rooms.join's token first, so room calls don't start with a team_is_restricted refusal
    const roomTeams = () =>
      preferTeam(candidateTeams(readLocalConfigTeams(), routeTeamId(location.pathname)), call.joinedTeam());
    const showThreadInSlack = async ({ channelId, threadTs }: ThreadTarget) => {
      await this.api.redux.dispatchThunk('showThread', { channelId, threadTs });
      this.leaveCall();
      this.focusSlack();
    };
    const fetchRoom = async (roomId: string) =>
      (await callWithFallback<{ room?: unknown }>(roomTeams(), 'screenhero.rooms.info', { room: roomId })).result.room;
    const resolveThread = () =>
      findHuddleThread({
        getCall: call.state.get,
        getCachedThread: (roomId) => this.api.redux.getRawState()?.huddlesCanvas?.byHuddleId?.[roomId]?.thread,
        getRoom: fetchRoom,
      });
    return {
      desktop: this.api.loader === 'electron',
      automaticPip,
      effectDrafts: this.effectDrafts,
      useSettings: () => React.useSyncExternalStore(this.huddleSettings.subscribe, this.huddleSettings.get),
      setSetting: async (key, value) => {
        await this.api.settings.set(key, value);
      },
      useShortcutStatus: () => React.useSyncExternalStore(this.shortcutStatus.subscribe, this.shortcutStatus.get),
      useSlackPref: (key) => this.api.redux.useReduxState((state) => state.userPrefs?.[key] === true) ?? false,
      setSlackPref: async (pref, value) => {
        await this.api.redux.dispatchThunk('setUserPrefByApi', { pref, value });
      },
      linuxAudioApps: () => this.api.main.call('linuxAudioApps'),
      useShareAudio: () => React.useSyncExternalStore(this.sharingAudio.subscribe, this.sharingAudio.get),
      toggleScreenShare: () => shareScreen(),
      restartScreenShare: () => shareScreen(true),
      openSettings: (page) => this.openSettings(page, surface === 'pip' ? document : doc),
      useInlineLayout: () => React.useSyncExternalStore(this.inlineLayout.subscribe, this.inlineLayout.get),
      useCallSurface: () => {
        const current = React.useSyncExternalStore(this.callSurface.subscribe, this.callSurface.get);
        return React.useSyncExternalStore(this.autoPipVisible.subscribe, this.autoPipVisible.get) ? 'pip' : current;
      },
      openCall: this.openCall,
      openFullCall: this.openFullCall,
      document: doc,
      surface,
      moveCall: this.moveCall,
      fitPip: this.pipWindow.fit,
      movePip: async (view, left, top) => {
        if (this.api.loader === 'electron') await this.api.main.call('movePip', view.name, left, top);
        else view.moveTo(left, top);
      },
      rememberPip: this.pipWindow.remember,
      usePipLayout: () => {
        const size = React.useSyncExternalStore(this.pipWindow.subscribe, this.pipWindow.customSize);
        return size ? pipLayoutAt(size, this.canHover()) : this.config.pipLayout;
      },
      choosePipLayout: async (layout) => {
        if (layout === this.config.pipLayout) this.pipWindow.resetSize({ refit: true });
        else await this.api.settings.set('pipLayout', layout);
      },
      openChannel: async () => {
        const { channelId } = call.state.get();
        if (!channelId) return;
        await this.api.redux.dispatchThunk('handleDeepLink', {
          uri:
            'slack://channel?team=' +
            encodeURIComponent(this.api.redux.getRawState()?.selfTeamIds?.teamId ?? '') +
            '&id=' +
            encodeURIComponent(channelId),
        });
        this.leaveCall();
        this.focusSlack();
      },
      useTopic: () => {
        const roomId = React.useSyncExternalStore(call.state.subscribe, call.state.get).roomId;
        return this.api.redux.useReduxState((s) => roomTopic(s.allCalls?.byId?.[roomId])) ?? '';
      },
      setPins: async (keys, card) => {
        if (card) {
          await this.api.settings.set('cardButtons', keys.slice(0, 3).join(','));
          return;
        }
        for (const key of meta.buttonKeys)
          if (this.config[key] !== keys.includes(key)) await this.api.settings.set(key, keys.includes(key));
        if (!this.config.compactControls) await this.api.settings.set('compactControls', true);
      },
      call,
      searchInviteMembers: async (query, channelId) => {
        const results = await completeInviteSearch(
          await this.api.redux.dispatchThunk('autocompleteMembers', {
            query,
            channelId,
            enableBots: false,
            enableBroadcastKeywords: false,
            enableUserGroups: false,
            limit: 20,
            searcherKey: 'slick-huddle-invite',
          }),
        );
        const membership = this.api.redux.getRawState()?.membership?.[channelId];
        return results.map((member) => ({
          ...member,
          inChannel: membership?.[member.id]?.isKnown ? !!membership[member.id].isMember : undefined,
        }));
      },
      inviteDescription: (channelId) => {
        const channel = channels.getCachedChannel(channelId);
        return channel?.is_private || channel?.is_group || channel?.is_im || channel?.is_mpim
          ? 'People outside this conversation can join, but may not see its messages.'
          : 'Slack will notify the people you invite.';
      },
      copyHuddleLink: async (roomId) => {
        const current = call.state.get();
        if (current.status !== 'connected' || current.roomId !== roomId) throw new Error('This huddle has ended.');
        const result = await this.api.redux.dispatchThunk('getLink', {
          channelId: current.channelId,
          reason: 'huddle-copy-link',
        });
        if (call.state.get().roomId !== roomId || call.state.get().status !== 'connected')
          throw new Error('This huddle has ended.');
        if (typeof result?.link !== 'string' || !result.link.startsWith('https://'))
          throw new Error('Huddle link unavailable.');
        await doc.defaultView!.navigator.clipboard.writeText(result.link);
        this.toasts.add({ kind: 'success', text: 'Huddle link copied', from: surface });
      },
      inviteMember: (roomId, userId) =>
        inviteHuddleMember({
          getCall: call.state.get,
          roomId,
          userId,
          notify: (args) => this.api.redux.dispatchThunk('notifyMember', args),
        }),
      usePeopleInHuddle: () => {
        const { channelId, localUserId } = React.useSyncExternalStore(call.state.subscribe, call.state.get);
        const key = this.api.redux.useReduxState((state) => huddleParticipantKey(state, channelId, localUserId)) ?? '';
        return React.useMemo(() => (key ? key.split(',') : []), [key]);
      },
      useInvitees: () => {
        const { roomId, participants, dropped, localUserId } = React.useSyncExternalStore(
          call.state.subscribe,
          call.state.get,
        );
        const key = this.api.redux.useReduxState((state) => pendingInviteeKey(state, roomId)) ?? '';
        return React.useMemo(
          () => parsePendingInvitees(key, [...participants, ...dropped.map(({ userId }) => userId), localUserId]),
          [key, participants, dropped, localUserId],
        );
      },
      useSidebar: () => React.useSyncExternalStore(this.sidebar.subscribe, this.sidebar.get),
      showSidebar: async (page) => {
        if (page !== 'chat') {
          this.thread.update((thread) => thread && { ...thread, open: false });
          this.sidebar.set(page);
          return;
        }
        const known = this.thread.get();
        if (known) {
          this.focusThreadComposer = !known.open;
          this.thread.set({ ...known, open: true });
          this.sidebar.set('chat');
          return;
        }
        const found = await resolveThread();
        if (!found) return;
        if (!this.findSlackThread()) return showThreadInSlack(found);
        this.focusThreadComposer = true;
        this.thread.set({ ...found, open: true, seenReplies: null });
        this.sidebar.set('chat');
      },
      markThreadSeen: (replies) =>
        this.thread.update((thread) =>
          thread && thread.seenReplies !== replies ? { ...thread, seenReplies: replies } : thread,
        ),
      takeThreadFocus: () => {
        const focus = this.focusThreadComposer;
        this.focusThreadComposer = false;
        return focus;
      },
      useReplyCount: (thread) =>
        this.api.redux.useReduxState((state) =>
          thread ? state?.messages?.[thread.channelId]?.[thread.threadTs]?.reply_count : undefined,
        ),
      showThreadInSlack,
      openThreadInSlack: async () => {
        const found = this.thread.get() ?? (await resolveThread());
        if (found) await showThreadInSlack(found);
      },
      useThread: () => React.useSyncExternalStore(this.thread.subscribe, this.thread.get),
      getPicker: this.findPicker,
      useBursts: () => React.useSyncExternalStore(this.bursts.subscribe, this.bursts.get),
      getReactionScope: () => {
        const parts = this.slackScopeParts();
        return parts && createSlackScope(parts);
      },
      renderEmoji: (value, size) => {
        const [name, tone] = value.split('::skin-tone-');
        const Emoji = this.api.elements.Emoji;
        return (
          <Emoji
            element={{ type: 'emoji', name, ...(tone ? { skin_tone: Number(tone) } : {}) }}
            emojiSize={size}
            isEmojiTooltipHidden
          />
        );
      },
      loadThemes: this.loadThemes,
      useThemes: () => this.api.redux.useReduxState((state) => state.huddlesCanvas?.backgrounds),
      useThemeId: (room) =>
        this.api.redux.useReduxState((state) => state.huddlesCanvas?.byHuddleId?.[room]?.backgroundId) ?? '',
      chooseTheme: async (roomId, backgroundId) => {
        if (!this.config.showThemes || roomId !== call.state.get().roomId || !roomId) return;
        await this.api.redux.dispatchThunk('sendBackground', { huddleId: roomId, backgroundId });
      },
      canMute: this.canMute,
      toasts: this.toasts,
      useInviteDeclines: (room) => {
        const statuses = this.api.redux.useReduxState(
          (s) => s.huddlesCanvas?.byHuddleId?.[room]?.lastInviteStatusByUser,
        );
        const last = React.useRef({ room, statuses });
        React.useEffect(() => {
          const prev = last.current;
          last.current = { room, statuses };
          if (!room || prev.room !== room) return;
          for (const [id, status] of Object.entries(statuses ?? {})) {
            if (status === 'declined' && !String(prev.statuses?.[id]).startsWith('declined'))
              this.toasts.add({
                kind: 'info',
                text: `${nameOf(id) || 'Someone'} declined the invitation`,
                userIds: [id],
              });
          }
        }, [room, statuses]);
      },
      useNotesId: (channelId) =>
        this.api.redux.useReduxState((state) => state.channels?.[channelId]?.properties?.meeting_notes?.file_id),
      createNotes: async () => {
        const { channelId, status } = call.state.get();
        const ch = this.api.redux.getRawState()?.channels?.[channelId];
        if (status !== 'connected' || !ch || ch.is_ext_shared || !(ch.is_member || ch.is_im || ch.is_mpim))
          throw new Error('Meeting notes are unavailable in this conversation.');
        if (!ch.properties?.meeting_notes?.file_id)
          await this.api.redux.dispatchThunk('createDocForMeetingNotes', { channelId });
      },
      openNotes: async (fileId) => {
        await this.api.redux.dispatchThunk('openDoc', { fileId, source: 'huddle_canvas_open' });
        this.focusSlack();
      },
      getCanvas: () => this.findCanvas(),
      getSlackThread: () => this.findSlackThread(),
      getProfileHover: () => this.findProfileHover(),
      setTopic: async (roomId, topic) => {
        const renamed = await setHuddleTopic({
          getCall: call.state.get,
          roomId,
          topic,
          rename: (args) =>
            callWithFallback(roomTeams(), 'screenhero.rooms.rename', { room: args.roomId, room_name: args.topic }),
        });
        this.transcripts.addEvents(roomId, [
          { type: 'topic-changed', userId: call.state.get().localUserId, detail: renamed },
        ]);
      },
      useTranscript: () => React.useSyncExternalStore(this.transcripts.current.subscribe, this.transcripts.current.get),
      useTranscriptionError: () =>
        React.useSyncExternalStore(this.transcriptionError.subscribe, this.transcriptionError.get),
      downloadTranscript: async () => {
        const transcript = this.transcripts.current.get();
        if (!transcript) return;
        const view = doc.defaultView ?? window;
        const channel = channels.getCachedChannel(transcript.channelId);
        const label = conversationLabel(channel, nameOf);
        const conversation = label === 'Huddle' ? '' : label;
        const text = transcriptText(transcript.entries, {
          title: !conversation ? 'Huddle' : `Huddle ${channel?.is_im ? 'with' : 'in'} ${conversation}`,
          nameOf: (userId) => nameOf(userId) ?? userId,
          time: (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          date: (ms) =>
            new Date(ms).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
          exportedAt: Date.now(),
        });
        const fileName = transcriptFileName(conversation, transcript.startedAt);
        // Slack's desktop app drops downloads it didn't start itself.
        if (this.api.loader === 'electron') {
          const file = await this.api.main.call<string>('saveTranscript', fileName, text);
          return {
            name: file.split(/[\\/]/).pop() ?? fileName,
            show: () => this.api.main.call('showTranscript', file),
          };
        }
        const url = view.URL.createObjectURL(new view.Blob([text], { type: 'text/plain;charset=utf-8' }));
        const link = Object.assign(doc.createElement('a'), { href: url, download: fileName });
        doc.body.append(link);
        link.click();
        link.remove();
        view.setTimeout(() => view.URL.revokeObjectURL(url), 60_000);
        return { name: fileName, show: null };
      },
      useMember: members.useMember,
      showProfile: (userId) => {
        this.openProfile(userId);
        this.leaveCall();
        this.focusSlack();
      },
      conversationLabel: (channelId) => conversationLabel(channels.getCachedChannel(channelId), nameOf),
      useNoiseSuppression: () => React.useSyncExternalStore(this.noiseSuppression.subscribe, this.noiseSuppression.get),
      useBackgroundImages: () =>
        React.useSyncExternalStore(this.backgrounds.images.subscribe, this.backgrounds.images.get),
      addBackgroundImage: async (file) => (await this.backgrounds.add(file)).id,
      removeBackgroundImage: (id) => this.backgrounds.remove(id),
      setNoiseSuppression: (mode) => {
        if (mode !== 'off') call.setDevicePreferences({ noiseSuppressionOn: mode });
        void this.api.settings.set('noiseSuppression', mode);
      },
    };
  }
}
