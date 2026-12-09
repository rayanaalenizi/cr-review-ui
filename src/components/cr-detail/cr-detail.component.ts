import { Component, ElementRef, Input, OnChanges, OnInit, SimpleChanges, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { formatMoney, formatSignedMoney } from '../../common/money.util';
import { canActOnCr } from '../../common/permissions';
import { statusLabel } from '../../common/status';
import { buildDetailView, CrDetailView, DiffRowView, TimelineItemView } from './cr-detail.view';

/**
 * Change Request DETAIL page: loads a CR and renders the diff/preview, the approval timeline, and
 * permission-aware Approve/Reject actions. `load`, the diff binding, and the template skeleton are
 * provided; the timeline ordering, permission gating, actions, and reject validation are yours.
 */
@Component({
	selector: 'app-cr-detail',
	standalone: true,
	imports: [CommonModule, ReactiveFormsModule],
	templateUrl: './cr-detail.component.html',
	styles: [
		'.cr-diff__field--changed { font-weight: 600; background: #ffe7a8; border-radius: 3px; padding: 0 0.2em; }',
		'.cr-diff__totals th, .cr-diff__totals td { border-top: 2px solid #ccc; }',
	],
})
export class CrDetailComponent implements OnInit, OnChanges {
	@Input() id!: string;

	/** The loaded CR together with its display data, built once per load by `buildDetailView`. */
	state: ViewState<CrDetailView> = idle();
	submitting = false;
	actionError?: string;
	// TODO: add validation so the form is invalid until a reason is entered.
	rejectControl = new FormControl('', { nonNullable: true });

	/** The pane itself (always rendered): the focus target after Retry, while the Retry button disappears. */
	@ViewChild('region', { static: true }) private region?: ElementRef<HTMLElement>;

	readonly statusLabel = statusLabel;

	/** Incremented by every load(); a response is applied only if no newer load started since. */
	private loadSeq = 0;

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	/** First load. Covers both a template binding and a test that sets `id` directly (no ngOnChanges then). */
	ngOnInit(): void {
		void this.load();
	}

	/**
	 * Later `id` changes (the user clicked another row): reset per-CR UI state and reload.
	 * The first change is skipped because ngOnInit, which runs right after it, already loads.
	 */
	ngOnChanges(changes: SimpleChanges): void {
		const idChange = changes['id'];
		if (!idChange || idChange.firstChange) return;
		this.actionError = undefined;
		this.rejectControl.reset();
		void this.load();
	}

	async load(): Promise<void> {
		const seq = ++this.loadSeq;
		this.state = loading();
		this.actionError = undefined;
		try {
			const detail = await this.api.getChangeRequest(this.session.user, this.id);
			if (seq !== this.loadSeq) return; // a newer load started while this one was in flight
			this.state = { status: 'loaded', data: buildDetailView(detail) };
		} catch (err) {
			if (seq !== this.loadSeq) return;
			this.state = { status: 'error', data: null, error: (err as Error).message };
		}
	}

	/** Retry from the error state: keep keyboard focus inside this pane while it reloads. */
	retry(): Promise<void> {
		this.region?.nativeElement.focus();
		return this.load();
	}

	get detail(): CrDetail | null {
		return this.state.data?.cr ?? null;
	}

	get view(): CrDetailView | null {
		return this.state.data;
	}

	/** Diff rows for the preview panel. The same array on every call until the next load. */
	get diff(): DiffRowView[] {
		return this.state.data?.diff ?? [];
	}

	/** Approval timeline, oldest-first. The same array on every call until the next load. */
	get timeline(): TimelineItemView[] {
		return this.state.data?.timeline ?? [];
	}

	/** Whether the current user may approve the loaded CR: it awaits approval and their policy scope covers it. */
	get canApprove(): boolean {
		return this.canDecide;
	}

	/** Reject needs the same authority as approve (decision D3). */
	get canReject(): boolean {
		return this.canDecide;
	}

	private get canDecide(): boolean {
		const cr = this.detail;
		return !!cr && cr.status === 'PENDING_APPROVAL' && canActOnCr(this.session.user, cr);
	}

	fmt(amount: number): string {
		return this.detail ? formatMoney(amount, this.detail.currency) : String(amount);
	}

	/** Signed amount, e.g. +USD 500.00, for the delta. */
	fmtSigned(amount: number): string {
		return this.detail ? formatSignedMoney(amount, this.detail.currency) : String(amount);
	}

	trackBySku(_index: number, row: DiffRowView): string {
		return row.sku;
	}

	trackByIndex(index: number): number {
		return index;
	}

	async approve(): Promise<void> {
		// TODO: perform the approve action through the API and reflect the outcome in the view.
		throw new Error('approve() not implemented');
	}

	async reject(): Promise<void> {
		// TODO: require a valid rejectControl, then perform the reject action through the API and
		//       reflect the outcome in the view.
		throw new Error('reject() not implemented');
	}
}
