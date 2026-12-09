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
