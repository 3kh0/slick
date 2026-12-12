/** Every method the main half will make as a saved account. */
export const SEND_AS_METHODS = new Set([
  'chat.postMessage',
  'chat.update',
  'chat.delete',
  'chat.command',
  'chat.scheduleMessage',
  'drafts.create',
  'drafts.update',
  'drafts.delete',
  'reactions.add',
  'reactions.remove',
  'files.getUploadURL',
  'files.completeUpload',
  'conversations.info',
  'conversations.join',
  'conversations.mark',
  'subscriptions.thread.mark',
  'blocks.actions',
  'chat.attachmentAction',
  'chat.attachmentSuggestion',
]);

/** Calls that follow whoever you're acting as. */
const ACTING_METHODS = new Set([
  'chat.postMessage',
  'chat.command',
  'reactions.add',
  'reactions.remove',
  'files.getUploadURL',
]);

export type RouteContext = {
  acting: string | null;
  /** Workspace member id -> saved account id, for every alt usable in this workspace. */
  alts: ReadonlyMap<string, string>;
  /** Author of a message, from Redux. */
  authorOf: (channel: string, ts: string) => string | undefined;
  /** Account remembered for a client_msg_id, file id or draft id. */
  remembered: (id: string) => string | undefined;
};

export type ApiArgs = Record<string, unknown>;

function idsIn(value: unknown): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('[')) {
      try {
        return idsIn(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    return trimmed.split(',').filter(Boolean);
  }
  if (Array.isArray(value))
    return value.flatMap((entry) =>
      typeof entry === 'string'
        ? [entry]
        : entry && typeof entry === 'object' && 'id' in entry
          ? [String(entry.id)]
          : [],
    );
  return [];
}

/** Which saved account a call should go out as, or null for the signed-in account. */
export function routeFor(method: string, args: ApiArgs | undefined, context: RouteContext): string | null {
  if (!SEND_AS_METHODS.has(method) || !args) return null;
  const sendAs = typeof args.send_as_user_id === 'string' ? context.alts.get(args.send_as_user_id) : undefined;
  if (sendAs) return sendAs;
  const clientId = typeof args.client_msg_id === 'string' ? context.remembered(args.client_msg_id) : undefined;
  if (clientId) return clientId;

  if (method === 'chat.update' || method === 'chat.delete') {
    if (typeof args.channel !== 'string' || typeof args.ts !== 'string') return null;
    const author = context.authorOf(args.channel, args.ts);
    return author ? (context.alts.get(author) ?? null) : null;
  }
  if (method === 'files.completeUpload') {
    for (const id of idsIn(args.files)) {
      const owner = context.remembered(id);
      if (owner) return owner;
    }
    return null;
  }
  if (method.startsWith('drafts.')) {
    const draft = typeof args.draft_id === 'string' ? context.remembered(args.draft_id) : undefined;
    if (draft) return draft;
    return method !== 'drafts.delete' && Number(args.date_scheduled) > 0 ? context.acting : null;
  }
  return ACTING_METHODS.has(method) ? context.acting : null;
}

const SERVER_DRAFT_ID = /^Dr[A-Z0-9]+$/;

export type AltCall = { method: string; args: ApiArgs; signedInDraft?: string };

/**
 * Drafts always live on the signed-in account. A routed call that names one of its drafts goes
 * out without it (scheduling becomes a fresh draft on the alt); the caller deletes the original.
 */
export function altCall(method: string, args: ApiArgs, remembered: (id: string) => string | undefined): AltCall {
  const draftId = args.draft_id;
  if (typeof draftId !== 'string' || remembered(draftId) || method === 'drafts.delete') return { method, args };
  const rest = { ...args };
  delete rest.draft_id;
  if (method === 'drafts.update') {
    delete rest.client_last_updated_ts;
    rest.client_msg_id ??= crypto.randomUUID();
    return { method: 'drafts.create', args: rest, signedInDraft: draftId };
  }
  // An unsynced draft is sent with its client UUID; there's nothing on the server to delete.
  return SERVER_DRAFT_ID.test(draftId) ? { method, args: rest, signedInDraft: draftId } : { method, args: rest };
}

/** Form fields for the main half: strings only, Slack-internal envelope fields dropped. */
export function formArgs(args: ApiArgs): Record<string, string> {
  const form: Record<string, string> = {};
  for (const [key, value] of Object.entries(args)) {
    if (key === 'token' || key === 'send_as_user_id' || value === undefined || value === null) continue;
    if (typeof value === 'string') form[key] = value;
    else if (typeof value === 'number' || typeof value === 'boolean') form[key] = String(value);
    else if (typeof value === 'object' && !(value instanceof Blob)) form[key] = JSON.stringify(value);
  }
  return form;
}

/** Ids worth remembering from a successful call, so follow-ups go out as the same account. */
export function idsToRemember(method: string, args: ApiArgs, result: Record<string, unknown>): string[] {
  const ids: string[] = [];
  if (typeof args.client_msg_id === 'string') ids.push(args.client_msg_id);
  if (method === 'files.getUploadURL' && typeof result.file === 'string') ids.push(result.file);
  if (method === 'files.getUploadURL' && typeof result.file_id === 'string') ids.push(result.file_id);
  if (method.startsWith('drafts.')) {
    const draft = result.draft as { id?: unknown } | undefined;
    if (typeof draft?.id === 'string') ids.push(draft.id);
  }
  return ids;
}

/** A Slack-shaped API error, so Slack's own failure handling (resend button, toasts) runs. */
export function slackError(method: string, args: ApiArgs, data: Record<string, unknown>): Error {
  const code = typeof data.error === 'string' ? data.error : 'unknown_error';
  return Object.assign(new Error(`${method} not ok: ${code} (as another account)`), {
    name: code,
    apiErrorCode: code,
    data,
    method,
    args,
    type: 'api',
    attempts: 1,
    status: 200,
  });
}
