import { statusLabel } from './status';

describe('statusLabel', () => {
	it('turns the enum into sentence-case words', () => {
		expect(statusLabel('PENDING_APPROVAL')).toBe('Pending approval');
		expect(statusLabel('APPLIED')).toBe('Applied');
	});
});
