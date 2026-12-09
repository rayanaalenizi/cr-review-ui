import { LineItem } from '../models/cr.models';

export type DiffKind = 'added' | 'removed' | 'changed' | 'unchanged';

/** Line-item fields compared between baseline and proposed (everything except the `sku` key). */
export type LineItemField = 'quantity' | 'unitPrice' | 'description';

const COMPARED_FIELDS: readonly LineItemField[] = ['quantity', 'unitPrice', 'description'];

export interface DiffRow {
	sku: string;
	kind: DiffKind;
	baseline?: LineItem;
	proposed?: LineItem;
	/** Set only on `changed` rows: which fields differ, in a fixed order (quantity, unitPrice, description). */
	changedFields?: LineItemField[];
}

/**
 * Compute the line-item diff shown in the preview panel: which SKUs were added, removed, changed,
 * or left unchanged between the baseline and the proposed line items.
 *
 * Lines are matched by `sku`. A matched line is `changed` when any compared field differs
 * (quantity, unit price or description); comparing only one field would report real changes as
 * unchanged. Row order: baseline order first (removed/changed/unchanged), then added lines in
 * proposed order.
 */
export function computeDiff(baseline: LineItem[], proposed: LineItem[]): DiffRow[] {
	const rows: DiffRow[] = [];
	const proposedBySku = new Map(proposed.map((p) => [p.sku, p]));
	const baselineBySku = new Map(baseline.map((b) => [b.sku, b]));

	for (const b of baseline) {
		const p = proposedBySku.get(b.sku);
		if (!p) {
			rows.push({ sku: b.sku, kind: 'removed', baseline: b });
			continue;
		}
		const changedFields = COMPARED_FIELDS.filter((field) => b[field] !== p[field]);
		if (changedFields.length > 0) {
			rows.push({ sku: b.sku, kind: 'changed', baseline: b, proposed: p, changedFields });
		} else {
			rows.push({ sku: b.sku, kind: 'unchanged', baseline: b, proposed: p });
		}
	}
	for (const p of proposed) {
		if (!baselineBySku.has(p.sku)) {
			rows.push({ sku: p.sku, kind: 'added', proposed: p });
		}
	}
	return rows;
}
