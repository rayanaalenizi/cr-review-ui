import { splitLabel, statusLabel, statusLabelParts } from './status';

describe('statusLabel', () => {
	it('turns the enum into sentence-case words', () => {
		expect(statusLabel('PENDING_APPROVAL')).toBe('Pending approval');
		expect(statusLabel('APPLIED')).toBe('Applied');
	});
});

describe('splitLabel', () => {
	it('splits after the first word and keeps the space with the rest', () => {
		expect(splitLabel('Pending approval')).toEqual({ lead: 'Pending', rest: ' approval' });
	});

	it('leaves a one-word label whole', () => {
		expect(splitLabel('Applied')).toEqual({ lead: 'Applied', rest: '' });
	});
});

describe('statusLabelParts', () => {
	it('joins back to the full label for every status', () => {
		for (const status of ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'APPLIED', 'REJECTED', 'CANCELLED'] as const) {
			const { lead, rest } = statusLabelParts(status);
			expect(lead + rest).toBe(statusLabel(status));
		}
	});

	it('returns the same object each time (no new object per change detection)', () => {
		expect(statusLabelParts('PENDING_APPROVAL')).toBe(statusLabelParts('PENDING_APPROVAL'));
	});
});
