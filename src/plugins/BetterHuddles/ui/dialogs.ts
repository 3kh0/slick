export interface DialogHandle {
  open: () => void;
}

export interface CallDialogs {
  invite: () => void;
  topic: () => void;
  settings: (section?: import('./context.ts').SettingsPage) => void;
}
