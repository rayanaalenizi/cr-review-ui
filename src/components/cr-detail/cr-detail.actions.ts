import { CrDetail, CrStatus, ReqUser } from '../../models/cr.models';
import { canActOnCr } from '../../common/permissions';
import { statusLabel } from '../../common/status';

/** The decisions a reviewer can take on a change request. */
export type ActionKind = 'approve' | 'reject';

/**
 * Where the Approve/Reject action stands. One value instead of loose booleans, so impossible
 * combinations (submitting AND failed, or an error left over from another action) cannot exist.
 *
 * A failed call does not prove the action failed: the server may have applied it before the
 * response was lost. So a failure goes through `reconciling` (re-reading the CR) and ends as:
 * - `reconciled`: the CR did change, so the action (or someone else's) went through;
 * - `failed`: the CR is unchanged, so retrying is safe;
 * - `unconfirmed`: the re-read failed too, so we cannot tell; the user must reload first.
 */
export type ActionState =
	| { status: 'idle' }
	| { status: 'submitting'; kind: ActionKind }
	| { status: 'reconciling'; kind: ActionKind; message: string }
	| { status: 'failed'; kind: ActionKind; message: string }
	| { status: 'unconfirmed'; kind: ActionKind; message: string }
	| { status: 'reconciled'; kind: ActionKind; message: string; tone: NoticeTone }
	| { status: 'succeeded'; kind: ActionKind };

export const IDLE_ACTION: ActionState = { status: 'idle' };

/**
 * How a confirmation reads: 'success' when the user's own action went through, 'info' for a neutral
 * update they did not make (someone else changed the CR). Shown as color plus icon plus text.
 */
export type NoticeTone = 'success' | 'info';

/** What to tell the user after a failed action turned out to have changed the CR. */
export interface ReconcileOutcome {
	message: string;
	tone: NoticeTone;
}

const BUSY_LABEL: Record<ActionKind, string> = { approve: 'Approving…', reject: 'Rejecting…' };
const DONE: Record<ActionKind, string> = { approve: 'approved', reject: 'rejected' };
const TARGET_STATUS: Record<ActionKind, CrStatus> = { approve: 'APPROVED', reject: 'REJECTED' };
const AUDIT_ACTION: Record<ActionKind, string> = { approve: 'APPROVE', reject: 'REJECT' };
const NOUN: Record<ActionKind, string> = { approve: 'approval', reject: 'rejection' };

/** Shown while the CR is re-read after a failed action. */
export const RECONCILING_MESSAGE = 'Checking the latest status…';

/** Shown when the re-read after a failed action fails as well. */
export const UNCONFIRMED_MESSAGE = "We couldn't confirm the latest status. Reload before trying again.";

/** "Couldn't approve this change request: Network error". */
export function actionErrorMessage(kind: ActionKind, err: unknown): string {
	const detail = err instanceof Error && err.message ? err.message : 'Something went wrong';
	return `Couldn't ${kind} this change request: ${detail}`;
}

/** "Change request approved." */
export function actionSuccessMessage(kind: ActionKind): string {
	return `Change request ${DONE[kind]}.`;
}

/**
 * After a failed `kind` call on `before`, compare it with the re-read `fresh` CR.
 * Returns null when the status is unchanged (the action did not happen, so a retry is safe),
 * otherwise what to show. It says "your ... went through" (a success) only when the CR has the target
 * status AND its last audit entry is that action by this user; any other change is reported as is,
 * in a neutral 'info' tone, because it is not the outcome the user asked for.
 */
export function reconcileOutcome(kind: ActionKind, before: CrDetail, fresh: CrDetail, userId: string): ReconcileOutcome | null {
	if (fresh.status === before.status) return null;
	const last = fresh.audit[fresh.audit.length - 1];
	if (fresh.status === TARGET_STATUS[kind] && last?.action === AUDIT_ACTION[kind] && last.byUserId === userId) {
		return { tone: 'success', message: `Your ${NOUN[kind]} went through, even though the response reported an error.` };
	}
	return {
		tone: 'info',
		message: `This change request was updated while your request was failing. It is now ${statusLabel(fresh.status)}.`,
	};
}

/**
 * Why `user` cannot approve or reject `cr`, as one line for the UI; null when they can.
 * This is the single source of truth for "may act": the component's canApprove/canReject use it too.
 * Permission is checked first: a viewer is told about their access, not about a status they cannot change.
 */
export function actionUnavailableReason(user: ReqUser | null | undefined, cr: CrDetail): string | null {
	if (!canActOnCr(user, cr)) return 'You have view-only access to this change request.';
	if (cr.status !== 'PENDING_APPROVAL') {
		return `Only change requests pending approval can be approved or rejected. This one is ${statusLabel(cr.status)}.`;
	}
	return null;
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

/** Neutral hint under an untouched, blank reason: it explains why Reject is disabled before any error shows. */
export const REJECT_REASON_HINT = 'Enter a reason to reject.';

/**
 * The hint for the reason field, or null. Shown while the reason is blank (empty or whitespace only)
 * and the field was not touched yet; once touched, the error message takes over. Pure.
 */
export function rejectReasonHint(value: string, touched: boolean): string | null {
	return !touched && value.trim() === '' ? REJECT_REASON_HINT : null;
}

/** True while kind is the action in flight (not the other one): its button shows a spinner and busy label. */
export function isActionBusy(kind: ActionKind, state: ActionState): boolean {
	return state.status === 'submitting' && state.kind === kind;
}

/** Button label: the busy label while that action is in flight, otherwise the idle label. */
export function actionButtonLabel(kind: ActionKind, state: ActionState, idleLabel: string): string {
	return isActionBusy(kind, state) ? BUSY_LABEL[kind] : idleLabel;
}
