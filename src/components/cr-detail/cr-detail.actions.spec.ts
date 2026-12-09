import { actionButtonLabel, actionErrorMessage, actionSuccessMessage, IDLE_ACTION } from './cr-detail.actions';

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
