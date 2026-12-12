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

/** Rows whose status matches `filter`; 'ALL' keeps every row. Pure, so it is unit-testable without TestBed. */
export function filterByStatus(rows: readonly CrSummary[], filter: StatusFilter): CrSummary[] {
	return filter === 'ALL' ? [...rows] : rows.filter((row) => row.status === filter);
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

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		void this.load();
	}

	async load(): Promise<void> {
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
			this.state = { status: 'loaded', data: mergeUpdate(this.state.data ?? [], update) };
		}
	}

	onFilterChange(value: string): void {
		// The select only offers known statuses; anything else falls back to showing everything.
		this.statusFilter = this.statuses.includes(value as StatusFilter) ? (value as StatusFilter) : 'ALL';
	}

	/** Show every row again. The Clear filter button disappears, so focus moves to the status select it reset. */
	clearFilter(): void {
		this.statusFilter = 'ALL';
		this.statusSelect?.nativeElement.focus();
	}

	/** Rows to render, after applying the active status filter. */
	get visibleRows(): CrSummary[] {
		return filterByStatus(this.state.data ?? [], this.statusFilter);
	}

	/** Loaded rows exist, but none match the active filter (distinct from an org with no CRs at all). */
	get isFilteredEmpty(): boolean {
		return this.state.status === 'loaded' && this.visibleRows.length === 0;
	}

	/** Signed, currency-formatted delta for a row, e.g. +USD 500.00. */
	deltaText(row: CrSummary): string {
		return formatSignedMoney(row.delta, row.currency);
	}

	trackById(_index: number, row: CrSummary): string {
		return row.id;
	}
}
