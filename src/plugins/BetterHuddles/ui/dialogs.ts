export interface DialogHandle {
  open: () => void;
}

export interface CallDialogs {
  invite: () => void;
  topic: () => void;
  settings: (section?: 'video') => void;
}
