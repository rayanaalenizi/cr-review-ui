import { computeDiff } from './diff.util';
import { LineItem } from '../models/cr.models';
import { details } from '../api/fixtures';

const base: LineItem[] = [
	{ sku: 'SKU-A', description: 'Widget A', quantity: 10, unitPrice: 500 },
	{ sku: 'SKU-B', description: 'Widget B', quantity: 30, unitPrice: 100 },
];

describe('computeDiff', () => {
	it('detects a removed sku', () => {
		expect(computeDiff(base, [base[0]]).find((r) => r.sku === 'SKU-B')?.kind).toBe('removed');
	});

	it('detects an added sku', () => {
		const rows = computeDiff(base, [...base, { sku: 'SKU-C', description: 'C', quantity: 1, unitPrice: 5 }]);
		expect(rows.find((r) => r.sku === 'SKU-C')?.kind).toBe('added');
	});

	it('detects a quantity-only change as changed', () => {
		// SKU-A quantity 10 -> 11 (same unit price) is a real change.
		const rows = computeDiff(base, [{ ...base[0], quantity: 11 }, base[1]]);
		expect(rows.find((r) => r.sku === 'SKU-A')?.kind).toBe('changed');
	});
});

describe('computeDiff field comparison', () => {
	const rowFor = (rows: ReturnType<typeof computeDiff>, sku: string) => rows.find((r) => r.sku === sku);

	it('marks a quantity-only change as changed and lists only quantity', () => {
		const row = rowFor(computeDiff(base, [{ ...base[0], quantity: 11 }, base[1]]), 'SKU-A');
		expect(row?.kind).toBe('changed');
		expect(row?.changedFields).toEqual(['quantity']);
	});

	it('marks a unit-price-only change as changed and lists only unitPrice', () => {
		const row = rowFor(computeDiff(base, [{ ...base[0], unitPrice: 550 }, base[1]]), 'SKU-A');
		expect(row?.kind).toBe('changed');
		expect(row?.changedFields).toEqual(['unitPrice']);
	});

	it('marks a description-only change as changed (CR-2 supplier change)', () => {
		const baseline = details['CR-2'].baselineLineItems;
		const proposed = details['CR-2'].proposedLineItems;
		const row = rowFor(computeDiff(baseline, proposed), 'SKU-B');
		expect(row?.kind).toBe('changed');
		expect(row?.changedFields).toEqual(['description']);
	});

	it('lists every differing field in a fixed order', () => {
		const row = rowFor(computeDiff(base, [{ ...base[0], description: 'Widget A v2', unitPrice: 1, quantity: 1 }, base[1]]), 'SKU-A');
		expect(row?.changedFields).toEqual(['quantity', 'unitPrice', 'description']);
	});

	it('reports identical lines as unchanged with no changedFields', () => {
		const rows = computeDiff(
			base,
			base.map((item) => ({ ...item })),
		);
		expect(rows.map((r) => r.kind)).toEqual(['unchanged', 'unchanged']);
		expect(rows.every((r) => r.changedFields === undefined)).toBe(true);
	});

	it('returns no rows when both sides are empty', () => {
		expect(computeDiff([], [])).toEqual([]);
	});

	it('reports every line as added when the baseline is empty', () => {
		expect(computeDiff([], base).map((r) => r.kind)).toEqual(['added', 'added']);
	});

	it('reports every line as removed when the proposal is empty', () => {
		expect(computeDiff(base, []).map((r) => r.kind)).toEqual(['removed', 'removed']);
	});

	it('orders rows by baseline order first, then added lines in proposed order', () => {
		const proposed: LineItem[] = [
			{ sku: 'SKU-D', description: 'D', quantity: 1, unitPrice: 1 },
			{ ...base[1], quantity: 31 },
			{ sku: 'SKU-C', description: 'C', quantity: 1, unitPrice: 1 },
		];
		const rows = computeDiff(base, proposed);
		expect(rows.map((r) => [r.sku, r.kind])).toEqual([
			['SKU-A', 'removed'],
			['SKU-B', 'changed'],
			['SKU-D', 'added'],
			['SKU-C', 'added'],
		]);
	});
});
