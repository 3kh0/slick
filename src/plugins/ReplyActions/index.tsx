import { SlickPlugin } from '$slick';
import type { Store } from '../../app/store.ts';
import { Editor } from './editor.tsx';
import * as meta from './meta.ts';
import { readRules, type Rule } from './rules.ts';
import { SendHooks, type InputProps } from './send.ts';
import { css } from './style.ts';

export default class ReplyActions extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['rules'];
  static readonly requiredAPIs = ['redux', 'channels', 'members', 'elements', 'addSendCheck'] as const;
  private rules!: Store<Rule[]>;

  start() {
    const { api } = this;
    const mac = /Mac/.test(navigator.platform);
    this.rules = new api.Store(readRules(this.config.rules));
    api.setStyle(css);
    api.settings.panel(() => <Editor api={api} rules={this.rules} mac={mac} />);
    const hooks = new SendHooks(api, this.rules.get, mac, (message) => {
      if (!api.isActive()) return;
      const Toast = api.getComponent<{ duration: number; children: React.ReactNode }>('Toast');
      if (Toast)
        void api.redux
          .dispatchThunk('enqueueToast', { element: <Toast duration={4000}>{message}</Toast> })
          .catch(() => {});
    });
    hooks.install();
    api.patchComponent<InputProps>('MessageInput', (Original) => (props) => {
      const send = props.sendMessage;
      const wrapped = React.useCallback<NonNullable<InputProps['sendMessage']>>(
        (options) => send && hooks.send(send, options),
        [send],
      );
      return <Original {...props} sendMessage={send ? wrapped : send} />;
    });
    hooks.listen(document);
    api.onDocument((doc) => hooks.listen(doc));
  }

  onSettingsChange() {
    this.rules.set(readRules(this.config.rules));
  }
}
