import { Component, ElementRef, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, ReqUser } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { formatMoney, formatSignedMoney } from '../../common/money.util';
import { canActOnCr } from '../../common/permissions';
import { statusLabel } from '../../common/status';
import { buildDetailView, CrDetailView, DiffRowView, TimelineItemView } from './cr-detail.view';
import { actionButtonLabel, actionErrorMessage, ActionKind, ActionState, actionSuccessMessage, IDLE_ACTION } from './cr-detail.actions';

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
		'.cr-actions__success:empty { margin: 0; }',
		'.cr-actions__success { color: #1a6b32; }',
		'.cr-actions__error { color: #b3261e; }',
	],
})
export class CrDetailComponent implements OnInit, OnChanges {
	@Input() id!: string;

	/** The loaded CR together with its display data, built once per load by `buildDetailView`. */
	/** Emits the updated CR after a successful Approve or Reject, so the shell can refresh the list. */
	@Output() changed = new EventEmitter<CrDetail>();

	/** The loaded CR together with its display data, built once per load by `buildDetailView`. */
	state: ViewState<CrDetailView> = idle();
	/** Approve/Reject progress. `submitting`, `actionError` and the button labels derive from it. */
	action: ActionState = IDLE_ACTION;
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
		this.rejectControl.reset();
		void this.load();
	}

	/** (Re)load the CR. Also ends any action UI: an action still in flight becomes stale (see runAction). */
	async load(): Promise<void> {
		const seq = ++this.loadSeq;
		this.state = loading();
		this.action = IDLE_ACTION;
		this.rejectControl.enable();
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

	/** True while Approve or Reject is in flight. Derived from `action`, so it cannot disagree with it. */
	get submitting(): boolean {
		return this.action.status === 'submitting';
	}

	/** The message of the last failed action, if the last action failed. */
	get actionError(): string | undefined {
		return this.action.status === 'failed' ? this.action.message : undefined;
	}

	/** The message of the last successful action, for the role="status" live region. */
	get actionSuccess(): string | undefined {
		return this.action.status === 'succeeded' ? actionSuccessMessage(this.action.kind) : undefined;
	}

	get approveLabel(): string {
		return actionButtonLabel('approve', this.action, 'Approve');
	}

	get rejectLabel(): string {
		return actionButtonLabel('reject', this.action, 'Reject');
	}

	approve(): Promise<void> {
		if (!this.canApprove) return Promise.resolve();
		return this.runAction('approve', (user, cr) => this.api.approve(user, cr.id, new Date().toISOString()));
	}

	reject(): Promise<void> {
		const reason = this.rejectControl.value.trim();
		if (!this.canReject || !reason) return Promise.resolve();
		return this.runAction('reject', (user, cr) => this.api.reject(user, cr.id, new Date().toISOString(), reason));
	}

	/**
	 * The one path every action takes: guard, call, then apply the outcome unless it is stale.
	 * A new action (say "Return to draft") is a button plus a method that calls this.
	 */
	private async runAction(kind: ActionKind, call: (user: ReqUser, cr: CrDetail) => Promise<CrDetail>): Promise<void> {
		const cr = this.detail;
		// Guarded here, not only by the disabled button: a double click or a direct call must not
		// send a second request (the mock API happily approves an APPROVED CR again).
		if (!cr || this.submitting) return;
		const seq = this.loadSeq; // a later load (another CR, or a reload) makes this result stale
		this.action = { status: 'submitting', kind };
		this.rejectControl.disable();
		try {
			const updated = await call(this.session.user, cr);
			if (seq !== this.loadSeq) return;
			this.state = { status: 'loaded', data: buildDetailView(updated) };
			this.action = { status: 'succeeded', kind };
			this.rejectControl.enable();
			if (kind === 'reject') this.rejectControl.reset();
			this.changed.emit(updated);
		} catch (err) {
			if (seq !== this.loadSeq) return;
			this.action = { status: 'failed', kind, message: actionErrorMessage(kind, err) };
			this.rejectControl.enable(); // the typed reason is kept so the user can retry
			this.afterActionFailed(kind, cr, seq);
		}
	}

	/**
	 * SEAM (Omar, next commit: PLAN item 5 / decision D4). The mock API can reject AFTER it has
	 * already written the change, so "failed" may mean "applied". Here we will re-read the CR,
	 * show its real status, and reconcile the message. Deliberately empty for now.
	 */
	// eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-empty-function
	private afterActionFailed(kind: ActionKind, cr: CrDetail, seq: number): void {}
}
