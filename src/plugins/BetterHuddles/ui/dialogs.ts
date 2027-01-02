export interface DialogHandle {
  open: () => void;
}

export interface CallDialogs {
  invite: () => void;
  reaction: string;
  stickers: string;
  theme: () => void;
  topic: () => void;
  settings: (section?: import('./context.ts').SettingsPage) => void;
}
