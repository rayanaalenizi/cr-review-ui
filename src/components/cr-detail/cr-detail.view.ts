import { CrDetail, LineItem, TimelineEntry } from '../../models/cr.models';
import { round2 } from '../../common/money.util';
import { computeDiff, DiffKind, DiffRow, LineItemField } from '../diff.util';

/** A diff row plus what the template needs: line totals and a per-field "changed" flag. */
export interface DiffRowView extends DiffRow {
	baselineLineTotal: number | null;
	proposedLineTotal: number | null;
	/** After minus before line total, rounded to cents: a removed line is minus its old total, an added line its new total. */
	lineDelta: number;
	changed: Record<LineItemField, boolean>;
	/** Badge text for the kind of change, e.g. 'Changed'. The template draws a matching SVG icon next to it. */
	kindLabel: string;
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
	/** One line about the diff, e.g. '1 changed, 1 unchanged'. */
	diffSummary: string;
}

/** Badge text and icon per kind of change. The icon is decoration: the text always says it. */
export const DIFF_KINDS: Record<DiffKind, { label: string; icon: string }> = {
	added: { label: 'Added', icon: '+' },
	removed: { label: 'Removed', icon: '\u2212' },
	changed: { label: 'Changed', icon: '\u270E' },
	unchanged: { label: 'Unchanged', icon: '=' },
};

const SUMMARY_ORDER: readonly DiffKind[] = ['added', 'removed', 'changed', 'unchanged'];

/** '1 added, 2 changed' in a fixed order, skipping kinds with no rows; 'No line items' for an empty diff. */
export function diffSummary(rows: readonly DiffRow[]): string {
	const parts = SUMMARY_ORDER.map((kind) => ({ kind, count: rows.filter((row) => row.kind === kind).length }))
		.filter((part) => part.count > 0)
		.map((part) => `${part.count} ${part.kind}`);
	return parts.length ? parts.join(', ') : 'No line items';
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

/** A line's quantity x unit price, rounded to cents. */
function lineTotal(item: LineItem): number {
	return round2(item.quantity * item.unitPrice);
}

/**
 * The money change of one diff row: proposed line total minus baseline line total. A missing side
 * counts as 0, so an added line is +its total and a removed line -its total. Pure.
 */
export function lineDelta(row: Pick<DiffRow, 'baseline' | 'proposed'>): number {
	const before = row.baseline ? lineTotal(row.baseline) : 0;
	const after = row.proposed ? lineTotal(row.proposed) : 0;
	return round2(after - before);
}

function toRowView(row: DiffRow): DiffRowView {
	const fields = row.changedFields ?? [];
	return {
		...row,
		baselineLineTotal: row.baseline ? lineTotal(row.baseline) : null,
		proposedLineTotal: row.proposed ? lineTotal(row.proposed) : null,
		lineDelta: lineDelta(row),
		changed: {
			quantity: fields.includes('quantity'),
			unitPrice: fields.includes('unitPrice'),
			description: fields.includes('description'),
		},
		kindLabel: DIFF_KINDS[row.kind].label,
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
	const diff = computeDiff(cr.baselineLineItems, cr.proposedLineItems).map(toRowView);
	return {
		cr,
		diff,
		diffSummary: diffSummary(diff),
		baselineTotal,
		proposedTotal,
		delta: round2(proposedTotal - baselineTotal),
		timeline: sortTimeline(cr.audit).map((entry) => ({ ...entry, label: actionLabel(entry.action) })),
	};
}
