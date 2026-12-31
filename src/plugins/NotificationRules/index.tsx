import { SlickPlugin, type NotificationContext, type NotificationPresentation, type SlackMessage } from '$slick';
import { Editor } from './editor.tsx';
import { memberName, redactMessage, sampleFor } from './message.ts';
import { compile, makeRule, type Decision, type Rule } from './rules.ts';
import * as meta from './meta.ts';
import { css } from './style.ts';
import { elementsContext } from './ui.tsx';

export default class NotificationRules extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['notifications', 'redux', 'react', 'menu', 'modal', 'messages', 'elements'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['rules'];

  private readonly saved = new this.api.Store<{ rules: Rule[]; error?: string }>({ rules: [] });
  private evaluate = compile([]);
  private decisions = new WeakMap<SlackMessage, Decision>();
  private modal?: { close(): void } | null;

  start() {
    this.onSettingsChange();
    this.api.setStyle(css);
    const { notifications } = this.api;
    notifications.filter((ctx) => this.decide(ctx)?.action !== 'hide');
    notifications.transform((ctx) => {
      const action = this.decide(ctx)?.action;
      if (ctx.message && (action === 'redact' || action === 'private'))
        return redactMessage(ctx.message, action === 'private');
    });
    notifications.present((ctx) => this.present(ctx));
    const Elements = elementsContext().Provider;
    const Panel = () => {
      const saved = this.saved.use();
      return (
        <Elements value={this.api.elements}>
          <Editor
            initial={saved.rules}
            error={saved.error}
            state={this.api.redux.getRawState() ?? {}}
            save={(json) => this.api.settings.set('rules', json)}
          />
        </Elements>
      );
    };
    this.api.settings.panel(() => <Panel />);
    this.api.menu.addMessageActions(({ channelId, ts }) =>
      !channelId || !ts
        ? []
        : [
            {
              id: 'slick-create-notification-rule',
              name: 'Create notification rule',
              onSelect: () => this.create(channelId, ts),
            },
          ],
    );
  }

  stop() {
    this.modal?.close();
  }

  onSettingsChange() {
    this.decisions = new WeakMap();
    try {
      const rules = JSON.parse(this.config.rules);
      this.evaluate = compile(rules);
      this.saved.set({ rules });
    } catch {
      this.saved.set({
        rules: this.saved.get().rules,
        error: 'Could not load the saved rules. Message alerts are hidden until you save valid rules.',
      });
    }
  }

  private create(channel: string, ts: string) {
    const message = this.api.messages.getRawMessage(channel, ts);
    const sender = message?.user ?? this.api.messages.getMessageBotId(message);
    const state = this.api.redux.getRawState() ?? {};
    const draft = makeRule(sender, channel);
    const name = sender && (memberName(state.members?.[sender]) || message?.bot_profile?.name || sender);
    draft.name = 'Hide alerts ' + (name ? 'from ' + name : 'in ' + (state.channels?.[channel]?.name || channel));
    const saved = this.saved.get();
    const Elements = elementsContext().Provider;
    const clear = () => {
      this.modal = null;
    };
    this.modal = this.api.modal.openModal({
      title: 'Create notification rule',
      showSubmitButton: false,
      onClose: clear,
      onCancel: clear,
      body: (
        <Elements value={this.api.elements}>
          <Editor
            initial={saved.rules}
            draft={draft}
            state={state}
            error={saved.error}
            save={async (json) => {
              if (this.saved.get() !== saved) throw new Error('Rules changed. Reopen this dialog to try again.');
              if (!(await this.api.settings.set('rules', json))) return false;
              this.modal?.close();
              return true;
            }}
          />
        </Elements>
      ),
    });
  }

  private decide(ctx: NotificationContext): Decision | undefined {
    const message = ctx.originalMessage;
    if (ctx.isCall || !message || (ctx.name !== 'showNotification' && ctx.name !== 'showSavedItemNotification')) return;
    const cached = this.decisions.get(message);
    if (cached) return cached;
    const saved = this.saved.get();
    let decision: Decision | undefined;
    if (saved.error) decision = { action: 'hide', silent: false };
    else if (saved.rules.length) {
      decision = this.evaluate(sampleFor(ctx, this.api.redux.getRawState() ?? {}));
      // Without access to the banner, hiding is the only way to keep the sender private.
      if (
        !this.api.notifications.canRewrite &&
        (decision.action === 'private' || (decision.action === 'redact' && ctx.name === 'showSavedItemNotification'))
      )
        decision = { ...decision, action: 'hide' };
    }
    if (decision) this.decisions.set(message, decision);
    return decision;
  }

  private present(ctx: NotificationContext): NotificationPresentation | undefined {
    const decision = this.decide(ctx);
    if (decision?.action === 'private')
      return { title: 'Slack', body: 'New message', anonymous: true, silent: decision.silent };
    // Reminders take their text from Slack's store, not the redacted message.
    if (decision?.action === 'redact') return { body: 'New message', silent: decision.silent };
    if (decision?.silent) return { silent: true };
  }
}
