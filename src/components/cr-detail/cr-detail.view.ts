import { CrDetail, LineItem, TimelineEntry } from '../../models/cr.models';
import { round2 } from '../../common/money.util';
import { computeDiff, DiffRow, LineItemField } from '../diff.util';

/** A diff row plus what the template needs: line totals and a per-field "changed" flag. */
export interface DiffRowView extends DiffRow {
	baselineLineTotal: number | null;
	proposedLineTotal: number | null;
	changed: Record<LineItemField, boolean>;
}

/** An audit entry plus a human-readable label for its action. */
export interface TimelineItemView extends TimelineEntry {
	label: string;
}

/** Everything the detail page displays, derived once per load from the API response. */
export interface CrDetailView {
	cr: CrDetail;
	diff: DiffRowView[];
	baselineTotal: number;
	proposedTotal: number;
	/** proposedTotal - baselineTotal, rounded to cents. */
	delta: number;
	/** Audit entries oldest-first. */
	timeline: TimelineItemView[];
}

const ACTION_LABELS: Record<string, string> = {
	CREATE: 'Created',
	SUBMIT: 'Submitted',
	SEND_FOR_APPROVAL: 'Sent for approval',
	APPROVE: 'Approved',
	REJECT: 'Rejected',
	APPLY: 'Applied',
	CANCEL: 'Cancelled',
};

/** 'SEND_FOR_APPROVAL' -> 'Sent for approval'; unknown actions -> 'Some action' from 'SOME_ACTION'. */
export function actionLabel(action: string): string {
	const known = ACTION_LABELS[action];
	if (known) return known;
	const words = action.toLowerCase().replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Sum of quantity x unit price, rounded to cents. */
export function lineItemsTotal(items: readonly LineItem[]): number {
	return round2(items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0));
}

/**
 * Audit entries oldest-first, as a new array (the response is never mutated).
 * Array.prototype.sort is stable, so entries with the same timestamp keep their original order.
 * An unparseable timestamp sorts last instead of scrambling the order (NaN breaks comparators).
 */
export function sortTimeline(audit: readonly TimelineEntry[]): TimelineEntry[] {
	const time = (entry: TimelineEntry): number => {
		const ms = Date.parse(entry.at);
		return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
	};
	return [...audit].sort((a, b) => {
		const ta = time(a);
		const tb = time(b);
		return ta === tb ? 0 : ta < tb ? -1 : 1;
	});
}

function toRowView(row: DiffRow): DiffRowView {
	const fields = row.changedFields ?? [];
	return {
		...row,
		baselineLineTotal: row.baseline ? round2(row.baseline.quantity * row.baseline.unitPrice) : null,
		proposedLineTotal: row.proposed ? round2(row.proposed.quantity * row.proposed.unitPrice) : null,
		changed: {
			quantity: fields.includes('quantity'),
			unitPrice: fields.includes('unitPrice'),
			description: fields.includes('description'),
		},
	};
}

/**
 * Build the detail page's display data from one API response. Pure: same input, same output, no
 * mutation. Called once per load, so change detection reuses the same arrays and objects instead of
 * rebuilding them (and the DOM rows) on every pass.
 *
 * Totals and delta are computed from the line items (decision D5), not copied from the response.
 */
export function buildDetailView(cr: CrDetail): CrDetailView {
	const baselineTotal = lineItemsTotal(cr.baselineLineItems);
	const proposedTotal = lineItemsTotal(cr.proposedLineItems);
	return {
		cr,
		diff: computeDiff(cr.baselineLineItems, cr.proposedLineItems).map(toRowView),
		baselineTotal,
		proposedTotal,
		delta: round2(proposedTotal - baselineTotal),
		timeline: sortTimeline(cr.audit).map((entry) => ({ ...entry, label: actionLabel(entry.action) })),
	};
}
