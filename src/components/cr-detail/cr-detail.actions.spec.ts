import { details, users } from '../../api/fixtures';
import {
	actionButtonLabel,
	actionErrorMessage,
	actionSuccessMessage,
	actionUnavailableReason,
	IDLE_ACTION,
	rejectReasonError,
} from './cr-detail.actions';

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
});
