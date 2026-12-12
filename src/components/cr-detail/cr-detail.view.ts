import { CrDetail, LineItem, TimelineEntry } from '../../models/cr.models';
import { formatMoney, round2 } from '../../common/money.util';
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
	/** Every diff row: changed, added and removed lines first, then unchanged ones (see orderDiffRows). */
	diff: DiffRowView[];
	/** The changed, added and removed rows, in diff order: always shown. */
	changedRows: DiffRowView[];
	/** The unchanged rows: collapsed behind a toggle when there are changes too (see collapsibleUnchanged). */
	unchangedRows: DiffRowView[];
	/** There is something to collapse: at least one unchanged row and at least one change. */
	collapsibleUnchanged: boolean;
	baselineTotal: number;
	proposedTotal: number;
	/** proposedTotal - baselineTotal, rounded to cents. */
	delta: number;
	/** Audit entries oldest-first. */
	timeline: TimelineItemView[];
	/** One line about the diff, e.g. '1 changed, 1 unchanged'. */
	diffSummary: string;
	/** A warning when the API's baselineTotal/newTotal disagree with the line items, or null when they agree. */
	totalsWarning: string | null;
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

/**
 * Diff rows split into what changed (added, removed, changed) and what did not, each in its original
 * order. Pure: a reviewer reads the changes first; the unchanged lines are context.
 */
export function splitDiffRows<T extends Pick<DiffRow, 'kind'>>(rows: readonly T[]): { changed: T[]; unchanged: T[] } {
	return {
		changed: rows.filter((row) => row.kind !== 'unchanged'),
		unchanged: rows.filter((row) => row.kind === 'unchanged'),
	};
}

/** Changed, added and removed rows first (stable: their order among themselves is kept), then unchanged ones. Pure. */
export function orderDiffRows<T extends Pick<DiffRow, 'kind'>>(rows: readonly T[]): T[] {
	const { changed, unchanged } = splitDiffRows(rows);
	return [...changed, ...unchanged];
}

/** Totals as the server sent them and as calculated from the line items. */
export interface TotalsPair {
	baseline: number;
	proposed: number;
}

/**
 * The warning shown when the server's totals and the line-item totals differ by a cent or more, or
 * null when they agree. Pure. The page always shows the line-item figures (decision D5); this tells
 * the reviewer that the server disagrees instead of hiding it.
 */
export function totalsMismatchWarning(server: TotalsPair, computed: TotalsPair, currency: string): string | null {
	const same = round2(server.baseline) === round2(computed.baseline) && round2(server.proposed) === round2(computed.proposed);
	if (same) return null;
	const pair = (t: TotalsPair) => `before ${formatMoney(t.baseline, currency)}, after ${formatMoney(t.proposed, currency)}`;
	return (
		`The totals from the server (${pair(server)}) don't match the line items (${pair(computed)}). ` +
		'The figures shown are calculated from the line items.'
	);
}

/** Text of the button that shows or hides the unchanged lines: 'Show 2 unchanged' or 'Hide unchanged'. Pure. */
export function unchangedToggleLabel(count: number, shown: boolean): string {
	return shown ? 'Hide unchanged' : `Show ${count} unchanged`;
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
 * Totals and delta are computed from the line items (decision D5), not copied from the response;
 * when the response's own totals disagree, `totalsWarning` says so.
 */
export function buildDetailView(cr: CrDetail): CrDetailView {
	const baselineTotal = lineItemsTotal(cr.baselineLineItems);
	const proposedTotal = lineItemsTotal(cr.proposedLineItems);
	const { changed, unchanged } = splitDiffRows(computeDiff(cr.baselineLineItems, cr.proposedLineItems).map(toRowView));
	const diff = [...changed, ...unchanged];
	return {
		cr,
		diff,
		changedRows: changed,
		unchangedRows: unchanged,
		collapsibleUnchanged: changed.length > 0 && unchanged.length > 0,
		diffSummary: diffSummary(diff),
		baselineTotal,
		proposedTotal,
		delta: round2(proposedTotal - baselineTotal),
		totalsWarning: totalsMismatchWarning(
			{ baseline: cr.baselineTotal, proposed: cr.newTotal },
			{ baseline: baselineTotal, proposed: proposedTotal },
			cr.currency,
		),
		timeline: sortTimeline(cr.audit).map((entry) => ({ ...entry, label: actionLabel(entry.action) })),
	};
}
