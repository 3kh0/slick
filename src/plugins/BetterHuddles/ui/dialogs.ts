export interface DialogHandle {
  open: () => void;
}

export interface CallDialogs {
  invite: () => void;
  reaction: () => void;
  stickers: () => void;
  theme: () => void;
  topic: () => void;
  settings: (section?: import('./context.ts').SettingsPage) => void;
}
