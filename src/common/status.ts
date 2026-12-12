import { CrStatus } from '../models/cr.models';

const STATUS_LABELS: Record<CrStatus, string> = {
	DRAFT: 'Draft',
	SUBMITTED: 'Submitted',
	PENDING_APPROVAL: 'Pending approval',
	APPROVED: 'Approved',
	APPLIED: 'Applied',
	REJECTED: 'Rejected',
	CANCELLED: 'Cancelled',
};

/**
 * Human-readable label for a CR status, e.g. 'PENDING_APPROVAL' -> 'Pending approval'.
 * Display only: code, data attributes and the API keep the raw enum value.
 */
export function statusLabel(status: CrStatus): string {
	return STATUS_LABELS[status] ?? status;
}

/** A label split after its first word: 'Pending approval' -> { lead: 'Pending', rest: ' approval' }. */
export interface StatusLabelParts {
	lead: string;
	/** The rest of the label with its leading space, or '' for a one-word label. */
	rest: string;
}

export function splitLabel(label: string): StatusLabelParts {
	const space = label.indexOf(' ');
	return space < 0 ? { lead: label, rest: '' } : { lead: label.slice(0, space), rest: label.slice(space) };
}

/** Built once, so the template gets the same object on every change detection. */
const STATUS_LABEL_PARTS = Object.fromEntries(
	Object.entries(STATUS_LABELS).map(([status, label]) => [status, splitLabel(label)]),
) as Record<CrStatus, StatusLabelParts>;

/**
 * The status label in two parts, for the list's pill: a very narrow list card hides `rest` on screen
 * (it shows "Pending") while screen readers still read the whole label.
 */
export function statusLabelParts(status: CrStatus): StatusLabelParts {
	return STATUS_LABEL_PARTS[status] ?? splitLabel(statusLabel(status));
}
