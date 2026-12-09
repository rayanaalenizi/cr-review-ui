/** The decisions a reviewer can take on a change request. */
export type ActionKind = 'approve' | 'reject';

/**
 * Where the Approve/Reject action stands. One value instead of loose booleans, so impossible
 * combinations (submitting AND failed, or an error left over from another action) cannot exist.
 */
export type ActionState =
	| { status: 'idle' }
	| { status: 'submitting'; kind: ActionKind }
	| { status: 'failed'; kind: ActionKind; message: string }
	| { status: 'succeeded'; kind: ActionKind };

export const IDLE_ACTION: ActionState = { status: 'idle' };

const BUSY_LABEL: Record<ActionKind, string> = { approve: 'Approving…', reject: 'Rejecting…' };
const DONE: Record<ActionKind, string> = { approve: 'approved', reject: 'rejected' };

/** "Couldn't approve this change request: Network error". */
export function actionErrorMessage(kind: ActionKind, err: unknown): string {
	const detail = err instanceof Error && err.message ? err.message : 'Something went wrong';
	return `Couldn't ${kind} this change request: ${detail}`;
}

/** "Change request approved." */
export function actionSuccessMessage(kind: ActionKind): string {
	return `Change request ${DONE[kind]}.`;
}

/** Longest rejection reason we accept, in characters. */
export const REJECT_REASON_MAX = 500;

/** The message for an invalid rejection reason, or null if the errors object has none we know. */
export function rejectReasonError(errors: Record<string, unknown> | null): string | null {
	if (!errors) return null;
	if (errors['required'] || errors['blank']) return 'Enter a reason for rejecting this change request.';
	if (errors['maxlength']) return `Keep the reason to ${REJECT_REASON_MAX} characters or fewer.`;
	return null;
}

/** Button label:the busy label while that action is in flight, otherwise the idle label. */
export function actionButtonLabel(kind: ActionKind, state: ActionState, idleLabel: string): string {
	return state.status === 'submitting' && state.kind === kind ? BUSY_LABEL[kind] : idleLabel;
}
