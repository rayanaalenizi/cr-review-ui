import {
	actionLabel,
	buildDetailView,
	diffSummary,
	lineDelta,
	lineItemsTotal,
	orderDiffRows,
	sortTimeline,
	splitDiffRows,
	totalsMismatchWarning,
	unchangedToggleLabel,
} from './cr-detail.view';
import { details } from '../../api/fixtures';
import { CrDetail, TimelineEntry } from '../../models/cr.models';

/** Deep copy so a test can never leak changes into the shared fixtures. */
const copy = (cr: CrDetail): CrDetail => JSON.parse(JSON.stringify(cr));

describe('buildDetailView', () => {
	it('computes CR-1 totals from the line items: 8000 -> 8500, delta +500', () => {
		const view = buildDetailView(copy(details['CR-1']));
		expect(view.baselineTotal).toBe(8000);
		expect(view.proposedTotal).toBe(8500);
		expect(view.delta).toBe(500);
	});

	it('computes a zero delta for CR-2 (description-only change)', () => {
		const view = buildDetailView(copy(details['CR-2']));
		expect(view.baselineTotal).toBe(3000);
		expect(view.proposedTotal).toBe(3000);
		expect(view.delta).toBe(0);
	});

	it('adds line totals and per-field change flags to each diff row', () => {
		const [skuA, skuB] = buildDetailView(copy(details['CR-1'])).diff;
		expect(skuA).toMatchObject({ sku: 'SKU-A', kind: 'changed', baselineLineTotal: 5000, proposedLineTotal: 5500 });
		expect(skuA.changed).toEqual({ quantity: true, unitPrice: false, description: false });
		expect(skuB).toMatchObject({ sku: 'SKU-B', kind: 'unchanged', baselineLineTotal: 3000, proposedLineTotal: 3000 });
		expect(skuB.changed).toEqual({ quantity: false, unitPrice: false, description: false });
	});

	it('leaves the missing side of an added or removed row without a line total', () => {
		const cr = copy(details['CR-3']);
		cr.proposedLineItems = [{ sku: 'SKU-D', description: 'New', quantity: 2, unitPrice: 25 }];
		const rows = buildDetailView(cr).diff;
		expect(rows.map((r) => [r.sku, r.kind, r.baselineLineTotal, r.proposedLineTotal])).toEqual([
			['SKU-C', 'removed', 1000, null],
			['SKU-D', 'added', null, 50],
		]);
	});

	it('orders the CR-1 timeline oldest-first (the fixture stores it newest-first)', () => {
		const view = buildDetailView(copy(details['CR-1']));
		expect(view.timeline.map((e) => e.action)).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
		expect(view.timeline.map((e) => e.label)).toEqual(['Created', 'Submitted', 'Sent for approval']);
	});

	it('does not mutate the response', () => {
		const cr = copy(details['CR-1']);
		const before = copy(cr);
		const view = buildDetailView(cr);
		expect(cr).toEqual(before);
		expect(view.timeline).not.toBe(cr.audit);
		expect(cr.audit.map((e) => e.action)).toEqual(['SEND_FOR_APPROVAL', 'SUBMIT', 'CREATE']);
	});

	it('rounds totals to cents', () => {
		const cr = copy(details['CR-3']);
		cr.baselineLineItems = [{ sku: 'SKU-C', description: 'C', quantity: 3, unitPrice: 0.1 }];
		cr.proposedLineItems = [{ sku: 'SKU-C', description: 'C', quantity: 3, unitPrice: 0.2 }];
		const view = buildDetailView(cr);
		expect(view.baselineTotal).toBe(0.3); // 3 * 0.1 is 0.30000000000000004 in floating point
		expect(view.proposedTotal).toBe(0.6);
		expect(view.delta).toBe(0.3);
	});
});

describe('sortTimeline', () => {
	const entry = (action: string, at: string): TimelineEntry => ({ action, byUserId: 'u', at });

	it('keeps the original order for entries with the same timestamp', () => {
		const at = '2026-03-01T09:00:00.000Z';
		const sorted = sortTimeline([entry('B', at), entry('OLDEST', '2026-02-01T00:00:00.000Z'), entry('C', at), entry('A', at)]);
		expect(sorted.map((e) => e.action)).toEqual(['OLDEST', 'B', 'C', 'A']);
	});

	it('sorts by instant, not by string, across time-zone offsets', () => {
		// 10:00+02:00 is 08:00Z, so it comes before 09:00Z even though "10" > "09" as text.
		const sorted = sortTimeline([entry('LATER', '2026-03-01T09:00:00Z'), entry('EARLIER', '2026-03-01T10:00:00+02:00')]);
		expect(sorted.map((e) => e.action)).toEqual(['EARLIER', 'LATER']);
	});

	it('puts entries with an unparseable timestamp last', () => {
		const sorted = sortTimeline([entry('BAD', 'not a date'), entry('OK', '2026-03-01T09:00:00Z')]);
		expect(sorted.map((e) => e.action)).toEqual(['OK', 'BAD']);
	});
});

describe('lineItemsTotal', () => {
	it('is 0 for no line items', () => {
		expect(lineItemsTotal([])).toBe(0);
	});
});

describe('actionLabel', () => {
	it('humanizes known and unknown actions', () => {
		expect(actionLabel('APPROVE')).toBe('Approved');
		expect(actionLabel('RETURN_TO_DRAFT')).toBe('Return to draft');
	});
});

describe('diffSummary', () => {
	const row = (kind: 'added' | 'removed' | 'changed' | 'unchanged') => ({ sku: kind, kind });

	it('counts rows per kind in a fixed order and skips kinds with none', () => {
		expect(diffSummary([row('unchanged'), row('changed'), row('added'), row('changed')])).toBe('1 added, 2 changed, 1 unchanged');
	});

	it('says so when there are no line items', () => {
		expect(diffSummary([])).toBe('No line items');
	});
});

describe('buildDetailView diff badges and summary', () => {
	it('labels each row with its kind and summarises CR-1 as 1 changed, 1 unchanged', () => {
		const view = buildDetailView(copy(details['CR-1']));
		expect(view.diff.map((r) => r.kindLabel)).toEqual(['Changed', 'Unchanged']);
		expect(view.diffSummary).toBe('1 changed, 1 unchanged');
	});
});

describe('lineDelta', () => {
	const item = { sku: 'SKU-X', description: 'X', quantity: 3, unitPrice: 10.1 };

	it('is the after line total minus the before line total', () => {
		expect(lineDelta({ baseline: { ...item, quantity: 10, unitPrice: 500 }, proposed: { ...item, quantity: 11, unitPrice: 500 } })).toBe(
			500,
		);
		expect(lineDelta({ baseline: { ...item, unitPrice: 20 }, proposed: { ...item, unitPrice: 15 } })).toBe(-15);
	});

	it('is 0 for an unchanged line', () => {
		expect(lineDelta({ baseline: item, proposed: item })).toBe(0);
	});

	it('counts the missing side of an added or removed line as 0', () => {
		expect(lineDelta({ proposed: item })).toBe(30.3);
		expect(lineDelta({ baseline: item })).toBe(-30.3);
	});

	it('is set on every row built by buildDetailView', () => {
		const cr = copy(details['CR-1']);
		cr.proposedLineItems = [cr.proposedLineItems[0], { sku: 'SKU-N', description: 'New', quantity: 1, unitPrice: 99.99 }];
		expect(buildDetailView(cr).diff.map((r) => [r.sku, r.lineDelta])).toEqual([
			['SKU-A', 500],
			['SKU-B', -3000],
			['SKU-N', 99.99],
		]);
	});
});

describe('orderDiffRows and splitDiffRows', () => {
	const rows = [
		{ sku: 'U1', kind: 'unchanged' as const },
		{ sku: 'C1', kind: 'changed' as const },
		{ sku: 'U2', kind: 'unchanged' as const },
		{ sku: 'R1', kind: 'removed' as const },
		{ sku: 'A1', kind: 'added' as const },
	];

	it('puts changed, removed and added rows first, then unchanged, each group in its original order', () => {
		expect(orderDiffRows(rows).map((r) => r.sku)).toEqual(['C1', 'R1', 'A1', 'U1', 'U2']);
	});

	it('splits rows into the changed group and the unchanged group without mutating the input', () => {
		const input = [...rows];
		const { changed, unchanged } = splitDiffRows(input);
		expect(changed.map((r) => r.sku)).toEqual(['C1', 'R1', 'A1']);
		expect(unchanged.map((r) => r.sku)).toEqual(['U1', 'U2']);
		expect(input).toEqual(rows);
	});

	it('handles an empty diff', () => {
		expect(orderDiffRows([])).toEqual([]);
	});
});

describe('buildDetailView collapsible unchanged lines', () => {
	it('is collapsible when there are both changes and unchanged lines (CR-1)', () => {
		const view = buildDetailView(copy(details['CR-1']));
		expect(view.collapsibleUnchanged).toBe(true);
		expect(view.changedRows.map((r) => r.sku)).toEqual(['SKU-A']);
		expect(view.unchangedRows.map((r) => r.sku)).toEqual(['SKU-B']);
		expect(view.diff.map((r) => r.sku)).toEqual(['SKU-A', 'SKU-B']);
	});

	it('is not collapsible without changes (CR-3) or without unchanged lines (CR-2)', () => {
		expect(buildDetailView(copy(details['CR-3'])).collapsibleUnchanged).toBe(false);
		expect(buildDetailView(copy(details['CR-2'])).collapsibleUnchanged).toBe(false);
	});
});

describe('unchangedToggleLabel', () => {
	it('names the count while collapsed, and offers to hide once shown', () => {
		expect(unchangedToggleLabel(3, false)).toBe('Show 3 unchanged');
		expect(unchangedToggleLabel(3, true)).toBe('Hide unchanged');
	});
});

describe('totalsMismatchWarning', () => {
	it('is null when the server totals match the line items, to the cent', () => {
		expect(totalsMismatchWarning({ baseline: 8000, proposed: 8500 }, { baseline: 8000, proposed: 8500 }, 'USD')).toBeNull();
		expect(totalsMismatchWarning({ baseline: 0.1 + 0.2, proposed: 1 }, { baseline: 0.3, proposed: 1 }, 'USD')).toBeNull();
	});

	it('names both pairs of totals when either one differs', () => {
		expect(totalsMismatchWarning({ baseline: 8000, proposed: 8600 }, { baseline: 8000, proposed: 8500 }, 'USD')).toBe(
			"The totals from the server (before USD 8,000.00, after USD 8,600.00) don't match the line items " +
				'(before USD 8,000.00, after USD 8,500.00). The figures shown are calculated from the line items.',
		);
		expect(totalsMismatchWarning({ baseline: 7999.99, proposed: 8500 }, { baseline: 8000, proposed: 8500 }, 'USD')).not.toBeNull();
	});
});

describe('buildDetailView totals warning', () => {
	it('has no warning for the fixtures, whose totals agree with their line items', () => {
		['CR-1', 'CR-2', 'CR-3', 'CR-9'].forEach((id) => expect(buildDetailView(copy(details[id])).totalsWarning).toBeNull());
	});

	it('warns when the response totals disagree, and still shows the line-item totals', () => {
		const cr = { ...copy(details['CR-1']), newTotal: 9000 };
		const view = buildDetailView(cr);
		expect(view.totalsWarning).toContain('(before USD 8,000.00, after USD 9,000.00)');
		expect(view.proposedTotal).toBe(8500);
	});
});
