import { AfterViewChecked, Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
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

/** How many rows each filter option would show: 'ALL' is every row, each status its own rows. */
export type FilterCounts = Record<StatusFilter, number>;

/**
 * Count rows per status (and in total), for the filter options. Every option gets a number, 0 included;
 * statuses that are not options are not counted. Pure.
 */
export function countByFilter(rows: readonly CrSummary[], filters: readonly StatusFilter[]): FilterCounts {
	const counts = Object.fromEntries(filters.map((filter) => [filter, 0])) as FilterCounts;
	counts.ALL = rows.length;
	rows.forEach((row) => {
		if (row.status in counts) counts[row.status] += 1;
	});
	return counts;
}

/** One option of the status select: the raw value, and its text, e.g. 'Pending approval (1)'. */
export interface FilterOption {
	value: StatusFilter;
	label: string;
}

/**
 * The status select's options. With counts (rows are loaded) each label ends in its count, e.g.
 * 'All (3)'; without (loading, error) just the label, so no option claims a misleading "(0)". Pure.
 */
export function filterOptions(filters: readonly StatusFilter[], counts: FilterCounts | null): FilterOption[] {
	return filters.map((value) => ({
		value,
		label: counts ? `${filterLabel(value)} (${counts[value]})` : filterLabel(value),
	}));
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
export class CrListComponent implements OnInit, AfterViewChecked {
	@Output() select = new EventEmitter<string>();
	/** Id of the CR open in the detail pane; its row is highlighted and marked aria-current. */
	@Input() selectedId: string | null = null;

	state: ViewState<CrSummary[]> = idle();
	statusFilter: StatusFilter = 'ALL';
	readonly statuses: StatusFilter[] = ['ALL', 'DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'APPLIED', 'REJECTED', 'CANCELLED'];
	/** The pill label ('Pending approval') split after its first word, so a very narrow card can show just "Pending". */
	readonly statusParts = statusLabelParts;
	readonly filterLabel = filterLabel;
	/** The status select's options with their counts, e.g. 'All (3)'. Rebuilt only when the rows change (setState). */
	options: FilterOption[] = filterOptions(this.statuses, null);
	/** 'up' | 'down' | 'zero' for a row's delta: drives its tint (the sign is in the text too). */
	readonly deltaSign = deltaSign;
	/** How many placeholder rows the loading skeleton shows. */
	readonly skeletonRows = [1, 2, 3, 4];

	/** Focus targets that always stay rendered, so focus never falls back to <body> when a button disappears. */
	@ViewChild('heading', { static: true }) private heading?: ElementRef<HTMLElement>;
	@ViewChild('statusSelect', { static: true }) private statusSelect?: ElementRef<HTMLSelectElement>;
	@ViewChild('refreshBtn', { static: true }) private refreshBtn?: ElementRef<HTMLButtonElement>;
	/** Only rendered in the error state, so not static: it exists once the view shows that state. */
	@ViewChild('retryBtn') private retryBtn?: ElementRef<HTMLButtonElement>;

	/**
	 * Where focus goes once a Refresh has settled and the view shows the result, or null. Set by
	 * refresh(), used (and cleared) in ngAfterViewChecked: only then is Refresh re-enabled (or Retry
	 * rendered), and a browser will not focus a disabled button.
	 */
	private focusAfterRefresh: 'refresh' | 'retry' | null = null;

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

	/** Incremented by every load(); a response is applied only if no newer load started since. */
	private loadSeq = 0;

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		void this.load();
	}

	async load(): Promise<void> {
		const seq = ++this.loadSeq;
		this.keepSelectedIfVisible();
		this.setState(loading());
		try {
			let rows = await this.api.listChangeRequests(this.session.user);
			if (seq !== this.loadSeq) return; // a newer load started while this one was in flight
			this.updates.forEach((update) => (rows = mergeUpdate(rows, update)));
			this.setState({ status: rows.length ? 'loaded' : 'empty', data: rows });
		} catch (err) {
			if (seq !== this.loadSeq) return;
			this.setState({ status: 'error', data: null, error: (err as Error).message });
		}
	}

	/** The list is loading: Refresh is disabled until it settles. */
	get isLoading(): boolean {
		return this.state.status === 'loading';
	}

	/**
	 * Reload the list from the header's Refresh button. The selection (an input from the shell) and
	 * the filter are untouched. The button is disabled while loading, which drops keyboard focus to
	 * the page in a browser, so focus is restored once the load settles (see ngAfterViewChecked).
	 */
	async refresh(): Promise<void> {
		if (this.isLoading) return; // also guarded here, not only by the disabled button
		await this.load();
		// Focusing here would be too early (QA-020): the button is still [disabled] until change detection runs.
		this.focusAfterRefresh = this.state.status === 'error' ? 'retry' : 'refresh';
	}

	/**
	 * QA-020: after a Refresh, put focus on Refresh again, or on Retry when the load failed (the next
	 * thing to do; the error text itself is announced by its role="alert"). Only if focus is still
	 * lost on the page: if the user moved to another control during a slow load, leave them there.
	 */
	ngAfterViewChecked(): void {
		const target = this.focusAfterRefresh;
		if (!target) return;
		this.focusAfterRefresh = null;
		const button = (target === 'retry' ? this.retryBtn : this.refreshBtn)?.nativeElement;
		const active = button?.ownerDocument.activeElement;
		const lost = !active || active === button?.ownerDocument.body || active === this.refreshBtn?.nativeElement;
		if (button && lost) button.focus();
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
			this.setState({ status: 'loaded', data: mergeUpdate(this.state.data ?? [], update) });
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
	 * QA-021: nothing matches the filter, yet the kept selected row is still listed. Then a one-line
	 * note under that row replaces the big filtered-empty state, which would read as "nothing here"
	 * right above a row. Null otherwise (only one row is ever kept).
	 */
	get keptOnlyRow(): CrSummary | null {
		return this.isFilteredEmpty ? this.visibleRows[0] ?? null : null;
	}

	/** The one place the view state changes, so the option counts can never disagree with the rows. */
	private setState(next: ViewState<CrSummary[]>): void {
		this.state = next;
		const rows = next.status === 'loaded' || next.status === 'empty' ? next.data ?? [] : null;
		this.options = filterOptions(this.statuses, rows ? countByFilter(rows, this.statuses) : null);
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

	trackByValue(_index: number, option: FilterOption): StatusFilter {
		return option.value;
	}

	trackById(_index: number, row: CrSummary): string {
		return row.id;
	}
}
