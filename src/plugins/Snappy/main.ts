import { app, session } from 'electron';
import type { SlickMainPlugin } from '$slick';
import { setSpellcheckDefault } from '../../desktop/patch.ts';

const plugin: SlickMainPlugin = {
  id: 'Snappy',
  capabilities: ['switches'],

  boot(ctx) {
    if (!ctx.settings.enabled) return;

    if (ctx.settings.disableSpellcheck === true) setSpellcheckDefault(false);

    // Larger V8 nursery cuts young-generation Scavenge GC pauses during Slack's
    // heavy boot and channel-switch allocation bursts without bloating heap.
    const existingJsFlags = app.commandLine.getSwitchValue('js-flags');
    if (!existingJsFlags.includes('--max-semi-space-size')) {
      const next = existingJsFlags ? `${existingJsFlags} --max-semi-space-size=8` : '--max-semi-space-size=8';
      ctx.switches.append('js-flags', next);
    }

    if (ctx.settings.ignoreGpuBlocklist) {
      ctx.switches.append('ignore-gpu-blocklist');
      ctx.log('ignoring the GPU blocklist');
    }
    if (ctx.settings.disableCrashReporter) {
      ctx.switches.append('disable-crashpad');
      ctx.switches.append('disable-crash-reporter');
      ctx.log('crash reporter disabled');
    }
  },

  ready(ctx) {
    const apply = (enabled: boolean, disableSpellcheck: unknown) => {
      const spellcheckOn = !(enabled && disableSpellcheck === true);
      setSpellcheckDefault(spellcheckOn);
      // Throws if the spellchecker isn't built in.
      try {
        session.defaultSession.setSpellCheckerEnabled(spellcheckOn);
      } catch {}
    };

    apply(ctx.settings.enabled, ctx.settings.disableSpellcheck);
    const dispose = ctx.onSettingsChange((settings) => apply(settings.enabled, settings.disableSpellcheck));
    return () => {
      dispose();
      apply(false, false);
    };
  },
};

export default plugin;
