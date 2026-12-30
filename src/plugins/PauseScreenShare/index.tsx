import { SlickPlugin } from '$slick';
import { ICONS } from './icons.ts';
import * as meta from './meta.ts';
import { createPauser } from './pauser.ts';

const PANEL_CLASS = 'p-huddle_mini_panel';
const STOP_CLASS = 'p-huddle_mini_panel__button--stop-screen-share-updated';
const ACTIVE_CLASS = 'p-huddle_mini_panel__button--active';

export default class PauseScreenShare extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private pauser: ReturnType<typeof createPauser> | undefined;
  private button: HTMLElement | undefined;
  private wrapper: HTMLElement | undefined;
  private root: HTMLElement | undefined;
  private guard: MutationObserver | undefined;
  private listeners: AbortController | undefined;

  start() {
    this.pauser = createPauser(
      () => ICONS[this.config.icon as keyof typeof ICONS] ?? ICONS['pause-filled'],
      () => this.paint(),
    );
    const Anchor = this.makeAnchor();
    // before the bar, so LetMeSee's anchor after it still finds it
    this.api.patchComponent('HuddleMiniPanel', (Original) => (props) => (
      <>
        <Anchor />
        <Original {...props} />
      </>
    ));
  }

  stop() {
    this.pauser?.dispose();
    this.pauser = undefined;
    this.unmountButton();
  }

  private makeAnchor(): React.FC {
    return () => {
      const ref = React.useRef<HTMLSpanElement>(null);
      React.useLayoutEffect(() => {
        let node = ref.current?.nextElementSibling;
        while (node && !node.classList.contains(PANEL_CLASS)) node = node.nextElementSibling;
        if (node) this.mountButton(node as HTMLElement);
      });
      React.useEffect(() => () => this.unmountButton(), []);
      return <span ref={ref} style={{ display: 'none' }} />;
    };
  }

  private mountButton(root: HTMLElement) {
    const stop = root.querySelector<HTMLElement>(`.${STOP_CLASS}`);
    if (stop && this.button?.isConnected && root.contains(this.button)) return;
    this.unmountButton();

    const mic = root.querySelector<HTMLElement>('.p-huddle_mini_panel__button--mute, [aria-label="Microphone"]');
    if (!stop || !mic?.parentElement) return;

    const wrapper = mic.parentElement.cloneNode(false) as HTMLElement;
    const button = mic.cloneNode(false) as HTMLElement;
    for (const name of ['id', 'aria-describedby', 'disabled', 'aria-checked', 'role']) button.removeAttribute(name);
    button.className = mic.className.replace(/\bp-huddle_mini_panel__button--mute\b/g, '').trim();
    button.classList.add('p-huddle_mini_panel__button');
    button.setAttribute('type', 'button');
    this.listeners = new AbortController();
    // delegated, so a re-rendered Stop button is still heard
    root.addEventListener(
      'click',
      (event) => {
        if (!(event.target as Element).closest(`.${STOP_CLASS}`)) return;
        for (const wait of [500, 1500, 4000, 10_000]) window.setTimeout(() => this.pauser?.clearIfStopped(), wait);
      },
      { capture: true, signal: this.listeners.signal },
    );
    button.addEventListener('click', (event) => {
      const pauser = this.pauser;
      if (!pauser) return;
      if (pauser.paused) pauser.resume();
      else if (!pauser.pause()) return this.showHint('Restart your share to pause it');
      if (event.detail) this.showHint(this.label());
    });
    button.addEventListener('mouseover', () => this.showHint(this.label()));
    button.addEventListener('mouseout', () => this.showHint(null));
    button.addEventListener('blur', () => this.showHint(null));

    wrapper.append(button);
    this.root = root;
    this.wrapper = wrapper;
    this.button = button;
    this.placeWrapper();
    this.guard = new MutationObserver(() => this.placeWrapper());
    this.guard.observe(root, { childList: true });
    this.paint();
  }

  // anywhere before Stop Sharing: insisting on "directly before" would fight LetMeSee forever
  private placeWrapper() {
    const { root, wrapper } = this;
    let top = root?.querySelector<HTMLElement>(`.${STOP_CLASS}`);
    if (!root || !wrapper) return;
    wrapper.style.display = top ? '' : 'none';
    if (!top) return;
    while (top.parentElement && top.parentElement !== root) top = top.parentElement;
    if (wrapper.parentElement === root && wrapper.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING)
      return;
    top.before(wrapper);
  }

  private unmountButton() {
    this.showHint(null);
    this.guard?.disconnect();
    this.listeners?.abort();
    this.guard = this.listeners = undefined;
    this.wrapper?.remove();
    this.wrapper = this.button = this.root = undefined;
  }

  private label(): string {
    return this.pauser?.paused ? 'Unpause screen share' : 'Pause screen share';
  }

  private showHint(text: string | null) {
    const root = this.root;
    if (!root) return;
    const activity = root.querySelector<HTMLElement>('.p-huddle_mini_panel__activity');
    let hint = root.querySelector<HTMLElement>('[data-pause-share="hint"]');
    if (text) {
      if (!hint) {
        hint = document.createElement('div');
        hint.className = 'p-huddle_mini_panel__hint_message';
        hint.dataset.pauseShare = 'hint';
        root.prepend(hint);
      }
      hint.textContent = text;
    } else hint?.remove();
    if (activity) activity.style.display = text ? 'none' : '';
  }

  private paint() {
    const button = this.button;
    if (!button) return;
    const paused = this.pauser?.paused ?? false;
    button.setAttribute('aria-label', this.label());
    button.classList.toggle(ACTIVE_CLASS, paused);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('d', ICONS[paused ? 'play-filled' : 'pause-filled']);
    svg.append(path);
    button.replaceChildren(svg);
  }
}
