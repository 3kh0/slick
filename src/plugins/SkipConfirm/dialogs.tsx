import type { SlickAPI } from '$slick';
import type { Action } from './meta.ts';

type Props = {
  channelId?: string;
  ts?: string;
  messageTs?: string;
  attachmentId?: number | string;
  unfurlUrl?: string | null;
  isContactCard?: boolean;
  isSkillCard?: boolean;
  isAnchorLink?: boolean;
  rollup?: unknown;
  useBulkDelete?: boolean;
  deleteThread?: boolean;
  isCanvasComment?: boolean;
  messageExists?: boolean;
  pin?: { type?: string; ts?: string };
  draft?: { client_draft_id?: string; date_scheduled?: number };
  savedItem?: { itemType?: string; itemId?: string };
};

type Own = (channelId: string, ts: string) => boolean;
const laterTypes = new Set(['message', 'file', 'list_record', 'list_record_field', 'canvas_section']);

export function actionFor(name: string, props: Props, own: Own): Action | undefined {
  const { channelId, ts, pin, draft, savedItem } = props;
  switch (name) {
    case 'BaseDeleteMessageDialog':
      if (props.rollup || props.useBulkDelete || props.deleteThread || props.isCanvasComment || !props.messageExists)
        return;
      if (channelId && ts && own(channelId, ts)) return 'deleteMessage';
      break;
    case 'BaseRemoveBroadcastDialog':
      if (channelId && ts && own(channelId, ts)) return 'broadcast';
      break;
    case 'BaseDeleteMessageAttachmentDialog':
      if (
        channelId &&
        props.messageTs &&
        props.attachmentId != null &&
        props.unfurlUrl &&
        !props.isContactCard &&
        !props.isSkillCard &&
        !props.isAnchorLink
      )
        return 'preview';
      break;
    case 'PinnedItemRemoveConfirm':
      if (channelId && pin?.type === 'message' && pin.ts) return 'unpin';
      break;
    case 'BaseDeleteDraftModal':
      if (draft?.client_draft_id) return draft.date_scheduled ? 'scheduled' : 'draft';
      break;
    case 'LaterRemoveModal':
      if (savedItem?.itemId && savedItem.itemType && laterTypes.has(savedItem.itemType)) return 'later';
  }
}

type Dialog = {
  ref?: React.Ref<{ onRequestGo?: () => void }>;
  onGo?: () => void;
  goButtonIsDisabled?: boolean;
  goButtonIsPending?: boolean;
};
type Button = { 'data-qa'?: string; type?: string; onClick?: () => void; disabled?: boolean; loading?: boolean };
type Request = { action: Action; used: boolean };

export function installDialogs(api: SlickAPI, own: Own, skip: (action: Action) => boolean) {
  const Scope = React.createContext<Request | null>(null);
  for (const name of [
    'BaseDeleteMessageDialog',
    'BaseRemoveBroadcastDialog',
    'BaseDeleteMessageAttachmentDialog',
    'PinnedItemRemoveConfirm',
    'BaseDeleteDraftModal',
    'LaterRemoveModal',
  ]) {
    api.patchComponent<Props>(name, (Original) => (props) => {
      // A key press must never accept a dialog that was already open.
      const [request] = React.useState(() => {
        const action = actionFor(name, props, own);
        return action && skip(action) ? { action, used: false } : null;
      });
      return (
        <Scope.Provider value={request}>
          <Original {...props} />
        </Scope.Provider>
      );
    });
  }

  api.patchComponent<Dialog>(
    { displayName: 'DeprecatedBaseDialog', filter: (type: any) => typeof type?.prototype?.onRequestGo === 'function' },
    (Original) => (props) => {
      const request = React.useContext(Scope);
      const ref = React.useRef<{ onRequestGo?: () => void }>(null);
      const eligible = request && ['deleteMessage', 'broadcast', 'preview', 'unpin'].includes(request.action);
      React.useLayoutEffect(() => {
        if (!eligible || request.used || !api.isActive()) return;
        request.used = true;
        if (!props.goButtonIsDisabled && !props.goButtonIsPending && typeof props.onGo === 'function')
          ref.current?.onRequestGo?.();
      }, []);
      return <Original {...props} ref={eligible && !props.ref ? ref : props.ref} />;
    },
  );

  api.patchComponent<{ children?: React.ReactNode }>('ModalFooterActions', (Original) => (props) => {
    const request = React.useContext(Scope);
    React.useLayoutEffect(() => {
      if (!request || request.used || !api.isActive()) return;
      const { action } = request;
      if (action !== 'draft' && action !== 'scheduled' && action !== 'later') return;
      request.used = true;
      const buttons = React.Children.toArray(props.children);
      if (buttons.length !== 2 || !React.isValidElement<Button>(buttons[1])) return;
      const button = buttons[1].props;
      if (button.type !== 'danger' || button.disabled || button.loading) return;
      if (action !== 'later' && button['data-qa'] !== 'drafts_page_draft_delete_confirm') return;
      if (typeof button.onClick === 'function') button.onClick();
    }, []);
    return <Original {...props} />;
  });
}
