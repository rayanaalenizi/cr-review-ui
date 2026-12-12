import { details, users } from '../../api/fixtures';
import {
	actionButtonLabel,
	actionErrorMessage,
	actionSuccessMessage,
	actionUnavailableReason,
	IDLE_ACTION,
	isActionBusy,
	reconcileOutcome,
	rejectReasonError,
	rejectReasonHint,
} from './cr-detail.actions';
import { CrDetail } from '../../models/cr.models';

describe('actionUnavailableReason', () => {
	it('is null when the user may act on a pending CR', () => {
		expect(actionUnavailableReason(users.approver, details['CR-1'])).toBeNull();
	});

	it('reports view-only access first, even when the status would also block', () => {
		expect(actionUnavailableReason(users.viewer, details['CR-1'])).toBe('You have view-only access to this change request.');
		expect(actionUnavailableReason(users.viewer, details['CR-2'])).toBe('You have view-only access to this change request.');
		expect(actionUnavailableReason(users.otherOrg, details['CR-1'])).toBe('You have view-only access to this change request.');
	});

	it('names the current status when the CR is not pending approval', () => {
		expect(actionUnavailableReason(users.approver, details['CR-2'])).toBe(
			'Only change requests pending approval can be approved or rejected. This one is Applied.',
		);
		expect(actionUnavailableReason(users.approver, details['CR-3'])).toBe(
			'Only change requests pending approval can be approved or rejected. This one is Draft.',
		);
	});
});

describe('rejectReasonError', () => {
	it('maps validator errors to one message each', () => {
		expect(rejectReasonError(null)).toBeNull();
		expect(rejectReasonError({ required: true })).toBe('Enter a reason for rejecting this change request.');
		expect(rejectReasonError({ blank: true })).toBe('Enter a reason for rejecting this change request.');
		expect(rejectReasonError({ maxlength: { requiredLength: 500, actualLength: 501 } })).toBe(
			'Keep the reason to 500 characters or fewer.',
		);
	});
});

describe('action messages and labels', () => {
	it('names the failed action and the cause', () => {
		expect(actionErrorMessage('approve', new Error('Network error'))).toBe("Couldn't approve this change request: Network error");
		expect(actionErrorMessage('reject', 'boom')).toBe("Couldn't reject this change request: Something went wrong");
	});

	it('announces the outcome of a successful action', () => {
		expect(actionSuccessMessage('approve')).toBe('Change request approved.');
		expect(actionSuccessMessage('reject')).toBe('Change request rejected.');
	});

	it('shows the busy label only on the button whose action is in flight', () => {
		const submittingApprove = { status: 'submitting', kind: 'approve' } as const;
		expect(actionButtonLabel('approve', submittingApprove, 'Approve')).toBe('Approving…');
		expect(actionButtonLabel('reject', submittingApprove, 'Reject')).toBe('Reject');
		expect(actionButtonLabel('reject', { status: 'submitting', kind: 'reject' }, 'Reject')).toBe('Rejecting…');
		expect(actionButtonLabel('approve', IDLE_ACTION, 'Approve')).toBe('Approve');
	});

	it('marks only the action in flight as busy (it gets the spinner)', () => {
		const submittingReject = { status: 'submitting', kind: 'reject' } as const;
		expect(isActionBusy('reject', submittingReject)).toBe(true);
		expect(isActionBusy('approve', submittingReject)).toBe(false);
		expect(isActionBusy('approve', { status: 'reconciling', kind: 'approve', message: 'x' })).toBe(false);
		expect(isActionBusy('approve', IDLE_ACTION)).toBe(false);
	});
});

describe('reconcileOutcome', () => {
	const before = details['CR-1']; // PENDING_APPROVAL
	const withEntry = (status: CrDetail['status'], action: string, byUserId: string): CrDetail => ({
		...before,
		status,
		audit: [...before.audit, { action, byUserId, at: '2026-12-09T10:00:00Z' }],
	});

	it('is null when the status did not change, so a retry is safe', () => {
		expect(reconcileOutcome('approve', before, { ...before }, users.approver.id)).toBeNull();
	});

	it('says the action went through when the CR has the target status and the last entry is ours', () => {
		expect(reconcileOutcome('approve', before, withEntry('APPROVED', 'APPROVE', users.approver.id), users.approver.id)).toEqual({
			tone: 'success',
			message: 'Your approval went through, even though the response reported an error.',
		});
		expect(reconcileOutcome('reject', before, withEntry('REJECTED', 'REJECT', users.approver.id), users.approver.id)).toEqual({
			tone: 'success',
			message: 'Your rejection went through, even though the response reported an error.',
		});
	});

	it('does not claim the action when someone else changed the CR, and reports it in a neutral info tone', () => {
		expect(reconcileOutcome('approve', before, withEntry('APPROVED', 'APPROVE', 'someone-else'), users.approver.id)).toEqual({
			tone: 'info',
			message: 'This change request was updated while your request was failing. It is now Approved.',
		});
		expect(reconcileOutcome('approve', before, withEntry('REJECTED', 'REJECT', 'someone-else'), users.approver.id)).toEqual({
			tone: 'info',
			message: 'This change request was updated while your request was failing. It is now Rejected.',
		});
	});
});

describe('rejectReasonHint', () => {
	it('hints while the reason is blank and untouched', () => {
		expect(rejectReasonHint('', false)).toBe('Enter a reason to reject.');
		expect(rejectReasonHint('  \n ', false)).toBe('Enter a reason to reject.');
	});

	it('gives no hint once there is text, or once the field was touched (the error takes over)', () => {
		expect(rejectReasonHint('Too expensive', false)).toBeNull();
		expect(rejectReasonHint('', true)).toBeNull();
	});
});
