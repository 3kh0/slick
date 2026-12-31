// Desktop also filters native notifications that bypass the renderer.

import { SlickPlugin, type RtmEvent } from '$slick';
import { isSlackbotNotice } from './detect.ts';
import * as meta from './meta.ts';

const MAX_REMEMBERED = 300;

export default class ShutUpSlackbot extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['notifications', 'rtm'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private marked = new Set<string>();

  start() {
    this.api.notifications.filter(({ name, message }) => name !== 'showNotification' || !isSlackbotNotice(message));
    this.api.rtm.on('message', (event) => this.consider(event));
  }

  private consider(event: RtmEvent) {
    const channel = event.channel;
    const ts = event.ts;
    if (typeof channel !== 'string' || typeof ts !== 'string') return;
    if (!isSlackbotNotice(event) || this.api.signal.aborted) return;

    void this.markRead(channel, ts);
  }

  private async markRead(channel: string, ts: string) {
    const key = `${channel}:${ts}`;
    if (this.marked.has(key)) return;
    this.marked.add(key);
    if (this.marked.size > MAX_REMEMBERED) {
      this.marked = new Set([...this.marked].slice(-MAX_REMEMBERED / 2));
    }

    try {
      await this.api.userAPI('conversations.mark', { channel, ts }, { signal: this.api.signal });
    } catch (error) {
      // Allow a later event to retry.
      this.marked.delete(key);
      this.log('could not mark the notice read', error);
    }
  }
}
