// Slack's nested-secondary-view layout stretches the channel header across the
// thread pane and pushes the pane below it. These overrides put the header back
// over the channel column only and give the thread pane the full workspace
// height, restoring the pre-nested layout. Selector for selector, each rule
// beats the Slack rule it overrides only by the scoping classes added here, so
// the rest of Slack's grid rules keep applying.
//
// Selectors verified against Slack's shipped client CSS (gantry build
// 1797878268) in a local reproduction of the nested DOM.

import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';

const CSS = `
/* Main window. Scoped like Slack scopes its own nested grid: the client root
   carries p-ia4_client--nested-secondary-view whenever a thread pane is open,
   and the AI-apps split view must keep its own layout. */
.p-ia4_client.p-ia4_client--nested-secondary-view:not(.p-ia4_client--with-ai-apps-split-view-showing)
  .p-view_contents--primary.nested.p-view_contents--secondary-visible {
  grid-area: 1 / 2 / 3 / 3;
}
.p-ia4_client.p-ia4_client--nested-secondary-view:not(.p-ia4_client--with-ai-apps-split-view-showing)
  .p-view_contents--primary.nested.p-view_contents--secondary-visible.p-view_contents--no-sidebar {
  grid-column: 1 / 2;
}
.p-ia4_client.p-ia4_client--nested-secondary-view:not(.p-ia4_client--with-ai-apps-split-view-showing)
  .p-view_contents--secondary.nested {
  grid-row: 1 / 3;
  /* Slack still caps the pane at 100vh - 44px from the old layout. The cap
     never bound while the header covered the pane's top, but it leaves a hole
     at the bottom once the pane is full height. */
  max-height: none;
}
.p-ia4_client.p-ia4_client--nested-secondary-view:not(.p-ia4_client--with-ai-apps-split-view-showing)
  .p-ia4_client__resizer--secondary {
  top: 0;
  bottom: 0;
  height: auto;
}

/* Pop-out windows: their nested wrapper uses the same two-row layout. The
   primary already spans the full height there, so only the columns, the
   secondary's row and the resizer need adjusting. Slick mirrors this sheet
   into pop-outs automatically. */
.p-window_layout_wrapper.p-window_layout_wrapper--nested
  .p-view_contents--primary.p-view_contents--secondary-visible {
  grid-column: 1 / 2;
}
.p-window_layout_wrapper.p-window_layout_wrapper--nested
  .p-view_contents--primary.p-view_contents--secondary-visible:not(.p-view_contents--no-sidebar) {
  grid-column: 2 / 3;
}
.p-window_layout_wrapper.p-window_layout_wrapper--nested .p-view_contents--secondary {
  grid-row: 1 / 3;
}
.p-window_layout_wrapper.p-window_layout_wrapper--nested .p-resizer--child-window-secondary {
  top: 1px;
  bottom: 0;
  height: auto;
}
`;

export default class UIFixes extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['fullHeightThreadPane'];

  start() {
    this.sync();
  }

  onSettingsChange() {
    this.sync();
  }

  private sync() {
    this.api.setStyle(this.config.fullHeightThreadPane ? CSS : null);
  }
}
