import { Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrStatus, CrSummary } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { deltaSign, formatSignedMoney } from '../../common/money.util';
import { statusLabel, statusLabelParts } from '../../common/status';
import { KeepTogetherPipe } from '../../common/keep-together';

export type StatusFilter = CrStatus | 'ALL';

/** Whether a row's status passes the filter; every row passes 'ALL'. */
export function matchesFilter(row: CrSummary, filter: StatusFilter): boolean {
	return filter === 'ALL' || row.status === filter;
}

/** Rows whose status matches `filter`; 'ALL' keeps every row. Pure, so it is unit-testable without TestBed. */
export function filterByStatus(rows: readonly CrSummary[], filter: StatusFilter): CrSummary[] {
	return filter === 'ALL' ? [...rows] : rows.filter((row) => matchesFilter(row, filter));
}

/**
 * Rows matching `filter`, plus the row with id `keepId` even when it no longer matches, in list
 * order. Used so the CR the user is working on does not vanish from the list when its status
 * changes under the active filter (approve CR-1 while filtered to "Pending approval"). Pure.
 */
export function filterKeeping(rows: readonly CrSummary[], filter: StatusFilter, keepId: string | null): CrSummary[] {
	return rows.filter((row) => matchesFilter(row, filter) || row.id === keepId);
}

/** The list-row fields of a CR. A CrDetail is also a CrSummary, so this drops the detail-only fields (audit, line items). */
export function toSummary(cr: CrSummary): CrSummary {
	return {
		id: cr.id,
		title: cr.title,
		status: cr.status,
		orgCode: cr.orgCode,
		delta: cr.delta,
		currency: cr.currency,
		updatedAt: cr.updatedAt,
	};
}

/**
 * `rows` with the row matching `update.id` replaced, unless that row is already as new or newer
 * (ISO timestamps compare correctly as strings). Rows that do not match are returned unchanged. Pure.
 */
export function mergeUpdate(rows: readonly CrSummary[], update: CrSummary): CrSummary[] {
	return rows.map((row) => (row.id === update.id && update.updatedAt > row.updatedAt ? toSummary(update) : row));
}

/** Display text for a filter option: 'All' or the status label. */
export function filterLabel(filter: StatusFilter): string {
	return filter === 'ALL' ? 'All' : statusLabel(filter);
}

/**
 * Change Request LIST page. Loads the caller's CRs and renders loading / loaded / empty / error
 * states, plus a status filter. The load + state handling are provided as the pattern; the status
 * filter (`visibleRows`) is yours to complete.
 */
@Component({
	selector: 'app-cr-list',
	standalone: true,
	imports: [CommonModule, KeepTogetherPipe],
	templateUrl: './cr-list.component.html',
})
export class CrListComponent implements OnInit {
	@Output() select = new EventEmitter<string>();
	/** Id of the CR open in the detail pane; its row is highlighted and marked aria-current. */
	@Input() selectedId: string | null = null;

	state: ViewState<CrSummary[]> = idle();
	statusFilter: StatusFilter = 'ALL';
	readonly statuses: StatusFilter[] = ['ALL', 'DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'APPLIED', 'REJECTED', 'CANCELLED'];
	/** The pill label ('Pending approval') split after its first word, so a very narrow card can show just "Pending". */
	readonly statusParts = statusLabelParts;
	readonly filterLabel = filterLabel;
	/** 'up' | 'down' | 'zero' for a row's delta: drives its tint (the sign is in the text too). */
	readonly deltaSign = deltaSign;
	/** How many placeholder rows the loading skeleton shows. */
	readonly skeletonRows = [1, 2, 3, 4];

	/** Focus targets that always stay rendered, so focus never falls back to <body> when a button disappears. */
	@ViewChild('heading', { static: true }) private heading?: ElementRef<HTMLElement>;
	@ViewChild('statusSelect', { static: true }) private statusSelect?: ElementRef<HTMLSelectElement>;

	/**
	 * Every update received from the detail pane, by id. A list load that started before an action
	 * can resolve after it with the old status, so each load re-applies these on top of its rows.
	 */
	private readonly updates = new Map<string, CrSummary>();

	/**
	 * Id of a row kept visible although it no longer matches the filter: the selected row, when its
	 * status changed while it was on screen. Cleared whenever the user changes the filter, so the
	 * filter then applies normally. It only counts while that row is still the selected one.
	 */
	private keptId: string | null = null;

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		void this.load();
	}

	async load(): Promise<void> {
		this.keepSelectedIfVisible();
		this.state = loading();
		try {
			let rows = await this.api.listChangeRequests(this.session.user);
			this.updates.forEach((update) => (rows = mergeUpdate(rows, update)));
			this.state = { status: rows.length ? 'loaded' : 'empty', data: rows };
		} catch (err) {
			this.state = { status: 'error', data: null, error: (err as Error).message };
		}
	}

	/** Retry from the error state. The Retry button is about to disappear, so focus moves to the list heading first. */
	retry(): Promise<void> {
		this.heading?.nativeElement.focus();
		return this.load();
	}

	/**
	 * Update one row in place after the detail pane changed a CR (approve, reject, or a reconcile).
	 * No reload: no loading flash, and the filter, selection and focus stay as they are.
	 */
	applyUpdate(cr: CrSummary): void {
		const update = toSummary(cr);
		this.updates.set(update.id, update);
		if (this.state.status === 'loaded') {
			this.keepSelectedIfVisible();
			this.state = { status: 'loaded', data: mergeUpdate(this.state.data ?? [], update) };
		}
	}

	onFilterChange(value: string): void {
		// The select only offers known statuses; anything else falls back to showing everything.
		this.statusFilter = this.statuses.includes(value as StatusFilter) ? (value as StatusFilter) : 'ALL';
		this.keptId = null; // a new filter applies to every row, the selected one included
	}

	/** Show every row again. The Clear filter button disappears, so focus moves to the status select it reset. */
	clearFilter(): void {
		this.statusFilter = 'ALL';
		this.keptId = null;
		this.statusSelect?.nativeElement.focus();
	}

	/**
	 * Rows to render: those matching the active status filter, plus the selected row if it was on
	 * screen when its status changed (see keptId).
	 */
	get visibleRows(): CrSummary[] {
		const keepId = this.keptId !== null && this.keptId === this.selectedId ? this.keptId : null;
		return filterKeeping(this.state.data ?? [], this.statusFilter, keepId);
	}

	/** A visible row that is only shown because it is selected: it gets a "Doesn't match the filter" note. */
	isOutsideFilter(row: CrSummary): boolean {
		return !matchesFilter(row, this.statusFilter);
	}

	/**
	 * Loaded rows exist, but none match the active filter (distinct from an org with no CRs at all).
	 * A kept selected row does not count as a match: the message still says nothing matches.
	 */
	get isFilteredEmpty(): boolean {
		return this.state.status === 'loaded' && !this.visibleRows.some((row) => matchesFilter(row, this.statusFilter));
	}

	/**
	 * Before rows change (an update or a reload): if the selected row is on screen now, remember to
	 * keep it there even if its new status no longer matches the filter. A selected row that the
	 * filter already hides stays hidden.
	 */
	private keepSelectedIfVisible(): void {
		if (this.selectedId !== null && this.visibleRows.some((row) => row.id === this.selectedId)) {
			this.keptId = this.selectedId;
		}
	}

	/** Signed, currency-formatted delta for a row, e.g. +USD 500.00. */
	deltaText(row: CrSummary): string {
		return formatSignedMoney(row.delta, row.currency);
	}

	trackById(_index: number, row: CrSummary): string {
		return row.id;
	}
}
