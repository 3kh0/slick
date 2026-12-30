// Slack's own React components by name, each a `lazyComponent` (renders
// nothing until its chunk loads). Only Button, Tooltip, Label, MenuTrigger,
// Popover, Menu, MenuItem, MenuItemHeader, MenuSeparator, Emoji,
// ConfirmationModal, ConnectedBaseAvatar, SvgIcon and BasicSelect have been
// observed rendering; the other names and all prop shapes are unverified
// Slack-private contracts, so don't put UI whose silent loss breaks a feature
// on them.

import { lazyComponent, reactReady } from '../slack/react.tsx';

export type SvgIconProps = {
  name: string;
  size?: number;
  inline?: boolean;
};

export type MrkdwnElementProps = {
  text: string;
};

/** One emoji, as a rich text element, at a size Slack has an image for. */
export type EmojiProps = {
  element: { type: 'emoji'; name: string; skin_tone?: number };
  emojiSize?: 'small' | 'medium' | 'large' | 'larger' | 'xlarge';
  isEmojiTooltipHidden?: boolean;
};

export type ButtonProps = {
  type?: 'primary' | 'ghost' | 'outline' | 'danger';
  size?: 'small' | 'medium' | 'large';
  icon?: string;
  href?: string;
  htmlType?: 'button' | 'submit' | 'reset';
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'size'>;

export type TooltipProps = {
  tip: React.ReactNode;
  position?: string;
  offsetY?: number;
  delay?: number;
  zIndex?: string;
  children?: React.ReactNode;
};

export type IconButtonBaseProps = {
  size?: string;
  className?: string;
  'aria-pressed'?: string;
  'aria-label'?: string;
  'data-qa'?: string;
  onClick?: () => void;
  tabIndex?: number;
  children?: React.ReactNode;
};

export type ConfirmationModalProps = {
  title?: React.ReactNode;
  children?: React.ReactNode;
  onSubmit?: () => void;
  onCancel?: () => void;
  onClose?: () => void;
  submitButtonText?: string;
  cancelButtonText?: string;
  submitButtonType?: 'primary' | 'danger';
  showCancelButton?: boolean;
  showSubmitButton?: boolean;
  disableSubmitButton?: boolean;
};

/** The error line under a form field, warning icon included. */
export type InlineAlertProps = {
  children?: React.ReactNode;
  className?: string;
  id?: string;
};

export type LabelProps = {
  text: React.ReactNode;
  htmlFor?: string;
  subtext?: React.ReactNode;
  optional?: boolean;
  type?: 'block' | 'inline';
  isDisabled?: boolean;
  className?: string;
  id?: string;
};

/** One row of a Slack menu. */
export type MenuTemplateItem = {
  key: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  type?: 'submenu' | 'separator' | 'header' | 'custom';
  /** The rows of a `submenu` item. */
  template?: MenuTemplateItem[];
  /** An `SvgIcon` name. */
  icon?: string;
  click?: (event?: unknown) => void;
  disabled?: boolean;
  danger?: boolean;
};

/** Slack's section wrapper: a FieldSet holding a Legend and its controls. */
export type FieldSetProps = {
  id?: string;
  'data-qa'?: string;
  'data-qa-section'?: string;
  children?: React.ReactNode;
};

export type LegendProps = {
  className?: string;
  children?: React.ReactNode;
};

/** The secondary line under a control. */
export type HintProps = {
  children?: React.ReactNode;
  className?: string;
};

export type SelectOption = { label: string; value: string };

export type BasicSelectProps = {
  selectId: string;
  options: SelectOption[];
  selectedOption?: SelectOption;
  onSelectionChange: (option: SelectOption) => void;
  width?: number | string;
  size?: 'small' | 'medium' | 'large';
  ariaLabel?: string;
  ariaDescribedBy?: string;
  maxListHeight?: number;
  selectDataQa?: string;
  isDisabled?: boolean;
};

export type BlocksProps = {
  msg: { blocks?: unknown[]; [key: string]: unknown };
  blocksContainerContext?: 'message' | string;
  streaming?: boolean;
};

/** Slack's avatar, for either a member (`userId`) or a bot (`botId`). */
export type AvatarProps = {
  userId?: string;
  botId?: string;
  /** The bot as the message recorded it, used until the store has its own copy. */
  botProfile?: object;
  /** An image set to draw instead of the member's or bot's own. */
  icons?: object;
  /** Side length in pixels; also picks which stored image size is used. */
  size?: number;
  className?: string;
  isInteractive?: boolean;
  showCard?: boolean;
  showTooltip?: boolean;
  messageTs?: string;
  ariaHidden?: string;
  tabIndex?: number;
  'data-qa'?: string;
};

/** Wraps a trigger so hovering it opens Slack's profile card. */
export type ProfileHoverTriggerProps = {
  memberId?: string;
  /** The bot (`B…`) whose app profile to show. */
  serviceId?: string;
  botProfile?: object;
  messageTs?: string;
  position?: string;
  /** Leave off the wrapper's own class. */
  noStyling?: boolean;
  children?: React.ReactNode;
};

export type MemberLinkProps = {
  id: string;
  className?: string;
  children?: React.ReactNode;
};

export type MenuFromTemplateProps = { template?: MenuTemplateItem[] };

/** Slack's popover, opened and placed by its props rather than a trigger. */
export type PopoverProps = {
  isOpen: boolean;
  targetBounds: { top: number; left: number; right: number; bottom: number; width?: number; height?: number };
  position?: string;
  offsetX?: number;
  offsetY?: number;
  onClose?: (event?: unknown) => void;
  useRestoreFocus?: boolean;
  shouldFade?: boolean;
  ariaHideApp?: boolean;
  children?: React.ReactNode;
};

/** The menu body that `MenuTrigger` renders inside its popover. */
export type MenuProps = {
  isOpen?: boolean;
  onClose?: (event?: unknown) => void;
  onTriggerClose?: (event?: unknown) => void;
  onMenuItemSelected?: (event?: unknown, item?: unknown) => void;
  menuClassNames?: string;
  width?: number;
  noMargin?: boolean;
  styleMode?: 'alternate';
  'aria-labelledby'?: string;
  children?: React.ReactNode;
};

export type MenuItemProps = {
  onSelected?: (event?: unknown) => void;
  className?: string;
  type?: 'radio' | 'checkbox';
  checked?: boolean;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  disabled?: boolean;
  danger?: boolean;
  children?: React.ReactNode;
};

/** A menu's title row; its id is `${for}-label`. */
export type MenuItemHeaderProps = { for?: string; label: React.ReactNode; className?: string };

export type MenuSeparatorProps = { noPadding?: boolean };

export type MenuTriggerProps = {
  position?: 'top' | 'bottom' | 'left' | 'right';
  isDisabled?: boolean;
  renderMenu: (menuProps: object) => React.ReactNode;
  children?: React.ReactNode;
};

export type FormTextInputProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  placeholder?: string;
  hintText?: string | null;
  errorText?: string | null;
  isDisabled?: boolean;
  isInvalid?: boolean;
  isRequired?: boolean;
  size?: 'small' | 'medium' | 'large';
  autoFocus?: boolean;
  autoComplete?: string;
  maxCharacterLimit?: number | null;
  className?: string;
};

export const elementsReady = (async () => {
  await reactReady;

  let item: React.ComponentType<MenuItemProps> | undefined;
  let header: React.ComponentType<MenuItemHeaderProps> | undefined;
  let separator: React.ComponentType<MenuSeparatorProps> | undefined;

  return {
    SvgIcon: lazyComponent<SvgIconProps>('SvgIcon'),
    Avatar: lazyComponent<AvatarProps>('ConnectedBaseAvatar'),
    ProfileHoverTrigger: lazyComponent<ProfileHoverTriggerProps>('ProfileHoverTrigger'),
    MemberLink: lazyComponent<MemberLinkProps>('MemberLink'),
    MrkdwnElement: lazyComponent<MrkdwnElementProps>('MrkdwnElement'),
    Emoji: lazyComponent<EmojiProps>('Emoji'),
    Button: lazyComponent<ButtonProps>('Button'),
    Tooltip: lazyComponent<TooltipProps>('Tooltip'),
    IconButtonBase: lazyComponent<IconButtonBaseProps>('IconButtonBase'),
    ConfirmationModal: lazyComponent<ConfirmationModalProps>('ConfirmationModal'),
    InlineAlert: lazyComponent<InlineAlertProps>('InlineAlert'),
    Label: lazyComponent<LabelProps>('Label'),
    FormTextInput: lazyComponent<FormTextInputProps>('FormTextInput'),
    FieldSet: lazyComponent<FieldSetProps>('FieldSet'),
    Legend: lazyComponent<LegendProps>('Legend'),
    Hint: lazyComponent<HintProps>('Hint'),
    BasicSelect: lazyComponent<BasicSelectProps>('BasicSelect'),
    Blocks: lazyComponent<BlocksProps>('Blocks'),
    MenuTrigger: lazyComponent<MenuTriggerProps>('MenuTrigger'),
    MenuFromTemplate: lazyComponent<MenuFromTemplateProps>('MenuFromTemplate'),
    Popover: lazyComponent<PopoverProps>('PopoverWithWindow'),
    Menu: lazyComponent<MenuProps>('withLogger(withWindow(Menu))'),
    // Slack checks row markers before rendering, so resolve on first access.
    get MenuItem() {
      return (item ??= lazyComponent<MenuItemProps>(['wrapMenuItem(MenuItem)', 'MenuItem'], undefined, {
        eager: true,
      }));
    },
    get MenuItemHeader() {
      return (header ??= lazyComponent<MenuItemHeaderProps>('MenuItemHeaderComponent', undefined, { eager: true }));
    },
    get MenuSeparator() {
      return (separator ??= lazyComponent<MenuSeparatorProps>('MenuSeparatorComponent', undefined, { eager: true }));
    },
  };
})();

export type ElementsAPI = Awaited<typeof elementsReady>;
