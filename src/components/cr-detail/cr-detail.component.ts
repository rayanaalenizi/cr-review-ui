import {
	AfterViewChecked,
	Component,
	ElementRef,
	EventEmitter,
	Input,
	OnChanges,
	OnInit,
	Output,
	SimpleChanges,
	ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, ReqUser } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { deltaSign, formatMoney, formatSignedMoney } from '../../common/money.util';
import { notBlankValidator } from '../../common/validators';
import { statusLabel } from '../../common/status';
import { buildDetailView, CrDetailView, DiffRowView, TimelineItemView, unchangedToggleLabel } from './cr-detail.view';
import {
	actionButtonLabel,
	actionErrorMessage,
	ActionKind,
	ActionState,
	actionSuccessMessage,
	IDLE_ACTION,
	isActionBusy,
	NoticeTone,
	RECONCILING_MESSAGE,
	reconcileOutcome,
	REJECT_REASON_MAX,
	rejectReasonError,
	rejectReasonHint,
	actionUnavailableReason,
	UNCONFIRMED_MESSAGE,
} from './cr-detail.actions';

/** Where focus goes after an action: the outcome notice, the button that was used, or Reload. */
type FocusTarget = 'notice' | ActionKind | 'reload';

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
})
export class CrDetailComponent implements OnInit, OnChanges, AfterViewChecked {
	@Input() id!: string;

	/**
	 * Emits the server's copy of a CR after Approve or Reject (or the re-read after a failed one), so the
	 * shell can refresh the list. It also fires when the result arrives after the user moved to another
	 * CR: the pane ignores a stale result, but the list must not. Every successful load emits too, so
	 * the list catches up whenever this pane sees a newer copy than the row it shows.
	 */
	@Output() changed = new EventEmitter<CrDetail>();

	/** The loaded CR together with its display data, built once per load by `buildDetailView`. */
	state: ViewState<CrDetailView> = idle();
	/** Approve/Reject progress. `submitting`, `actionError` and the button labels derive from it. */
	action: ActionState = IDLE_ACTION;
	/** Rejection reason: required, not whitespace-only, at most REJECT_REASON_MAX characters. Trimmed on send. */
	rejectControl = new FormControl('', {
		nonNullable: true,
		validators: [Validators.required, notBlankValidator, Validators.maxLength(REJECT_REASON_MAX)],
	});
	readonly reasonMax = REJECT_REASON_MAX;
	/** The unchanged diff lines are expanded. Collapsed by default, and again whenever another CR is opened. */
	showUnchanged = false;

	/** The pane itself (always rendered): the focus target after Retry, while the Retry button disappears. */
	@ViewChild('region', { static: true }) private region?: ElementRef<HTMLElement>;

	/** Focus targets after an action (QA-010). Inside *ngIf blocks, so not static: read after a view check. */
	@ViewChild('decision') private decisionCard?: ElementRef<HTMLElement>;
	@ViewChild('notice') private notice?: ElementRef<HTMLElement>;
	@ViewChild('approveBtn') private approveBtn?: ElementRef<HTMLButtonElement>;
	@ViewChild('rejectBtn') private rejectBtn?: ElementRef<HTMLButtonElement>;
	@ViewChild('reloadBtn') private reloadBtn?: ElementRef<HTMLButtonElement>;

	/**
	 * Where keyboard focus goes once the view shows an action's outcome, or null. Set when the outcome
	 * is applied, used (and cleared) in ngAfterViewChecked: only then is the notice filled in and the
	 * button re-enabled, and the browser will not focus a disabled button or an empty notice.
	 */
	private focusAfterAction: FocusTarget | null = null;

	readonly statusLabel = statusLabel;
	/** 'up' | 'down' | 'zero' for the delta stat's tint (the sign is in its text too). */
	readonly deltaSign = deltaSign;

	/** Incremented by every load(); a response is applied only if no newer load started since. */
	private loadSeq = 0;

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	/**
	 * QA-010: the used button is disabled (Approve) or removed (the reject form) while the action runs,
	 * so the browser drops focus to <body>. Once the outcome is on screen, put focus back in the
	 * Decision card. Only if focus is still lost or inside that card: if the user went elsewhere
	 * during a slow call, leave them there.
	 * "Lost" also covers the pane section itself (QA-011): a second click on the now-disabled button
	 * (a double-click) moves focus to its nearest focusable ancestor, which is this section (tabindex -1).
	 */
	ngAfterViewChecked(): void {
		const target = this.focusAfterAction;
		if (!target) return;
		this.focusAfterAction = null;
		const card = this.decisionCard?.nativeElement;
		if (!card) return;
		const active = card.ownerDocument.activeElement;
		const lost = !active || active === card.ownerDocument.body || active === this.region?.nativeElement;
		if (!lost && !card.contains(active)) return;
		const targets: Record<FocusTarget, ElementRef<HTMLElement> | undefined> = {
			notice: this.notice,
			approve: this.approveBtn,
			reject: this.rejectBtn,
			reload: this.reloadBtn,
		};
		targets[target]?.nativeElement.focus();
	}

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
		this.showUnchanged = false;
		void this.load();
	}

	/** (Re)load the CR. Also ends any action UI: an action still in flight becomes stale (see runAction). */
	async load(): Promise<void> {
		const seq = ++this.loadSeq;
		this.state = loading();
		this.action = IDLE_ACTION;
		this.focusAfterAction = null;
		this.rejectControl.enable();
		try {
			const detail = await this.api.getChangeRequest(this.session.user, this.id);
			if (seq !== this.loadSeq) return; // a newer load started while this one was in flight
			this.state = { status: 'loaded', data: buildDetailView(detail) };
			// Safety net: whenever this pane sees the server's copy, the list gets it too. The list keeps
			// a row unless this copy is newer, so this only ever corrects it (e.g. after an unknown outcome).
			this.changed.emit(detail);
		} catch (err) {
			if (seq !== this.loadSeq) return;
			this.state = { status: 'error', data: null, error: (err as Error).message };
		}
	}

	/**
	 * Full reload of the CR: Retry in the load-error state, and Reload in the unconfirmed state after a
	 * failed action whose re-read also failed. Keyboard focus stays inside this pane while it reloads.
	 */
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

	/** The unchanged rows are hidden: there are changes to show first, and the user has not expanded them. */
	get unchangedHidden(): boolean {
		return !!this.view?.collapsibleUnchanged && !this.showUnchanged;
	}

	get unchangedToggleLabel(): string {
		return unchangedToggleLabel(this.view?.unchangedRows.length ?? 0, this.showUnchanged);
	}

	toggleUnchanged(): void {
		this.showUnchanged = !this.showUnchanged;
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
		return !!this.detail && this.unavailableReason === null;
	}

	/** Why Approve/Reject are not offered (view-only access, or the status), or null when they are. */
	get unavailableReason(): string | null {
		const cr = this.detail;
		return cr ? actionUnavailableReason(this.session.user, cr) : null;
	}

	/**
	 * True right after a decision was recorded in this pane: the action succeeded, or a failed one was
	 * re-read and the CR had changed. The notice above Approve already says what happened.
	 */
	get decisionRecorded(): boolean {
		return this.action.status === 'succeeded' || this.action.status === 'reconciled';
	}

	/**
	 * The reason line under Approve. Hidden right after a decision: "Only change requests pending
	 * approval…" next to "Change request approved." reads like an error. Every other case keeps it.
	 */
	get unavailableNotice(): string | null {
		return this.decisionRecorded ? null : this.unavailableReason;
	}

	/** What describes the disabled Approve: the reason line, or after a decision the notice that records it. */
	get approveDescribedBy(): string | null {
		if (this.unavailableNotice) return 'cr-actions-unavailable';
		return this.decisionRecorded ? 'cr-actions-success' : null;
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

	/** True while the CR is re-read after a failed action. */
	get checking(): boolean {
		return this.action.status === 'reconciling';
	}

	/** True when the re-read after a failed action failed too: the CR on screen may be stale. */
	get unconfirmed(): boolean {
		return this.action.status === 'unconfirmed';
	}

	/**
	 * Approve/Reject must not run: a call or its follow-up re-read is in flight, or the outcome of
	 * the last call is unknown. Retrying before we know could apply the action twice.
	 */
	get actionsLocked(): boolean {
		return this.submitting || this.checking || this.unconfirmed;
	}

	/** The message of the last failed action. It stays on screen while we check and if we cannot confirm. */
	get actionError(): string | undefined {
		const a = this.action;
		return a.status === 'failed' || a.status === 'reconciling' || a.status === 'unconfirmed' ? a.message : undefined;
	}

	/** The message of the last successful (or reconciled) action, for the role="status" live region. */
	get actionSuccess(): string | undefined {
		if (this.action.status === 'succeeded') return actionSuccessMessage(this.action.kind);
		return this.action.status === 'reconciled' ? this.action.message : undefined;
	}

	/** Tone of that message: 'success' for the user's own action, 'info' when someone else changed the CR. */
	get actionSuccessTone(): NoticeTone | null {
		if (this.action.status === 'succeeded') return 'success';
		return this.action.status === 'reconciled' ? this.action.tone : null;
	}

	/** "Checking the latest status…" while re-reading after a failure, for its own role="status" region. */
	get checkingMessage(): string | undefined {
		return this.checking ? RECONCILING_MESSAGE : undefined;
	}

	readonly unconfirmedMessage = UNCONFIRMED_MESSAGE;

	get approveLabel(): string {
		return actionButtonLabel('approve', this.action, 'Approve');
	}

	get rejectLabel(): string {
		return actionButtonLabel('reject', this.action, 'Reject');
	}

	/** Approve is in flight: its button shows a spinner. */
	get approveBusy(): boolean {
		return isActionBusy('approve', this.action);
	}

	/** Reject is in flight: its button shows a spinner. */
	get rejectBusy(): boolean {
		return isActionBusy('reject', this.action);
	}

	approve(): Promise<void> {
		if (!this.canApprove) return Promise.resolve();
		return this.runAction('approve', (user, cr) => this.api.approve(user, cr.id, new Date().toISOString()));
	}

	reject(): Promise<void> {
		if (!this.canReject || this.actionsLocked) return Promise.resolve();
		if (this.rejectControl.invalid) {
			this.rejectControl.markAsTouched(); // a submit attempt shows the error even before a blur
			return Promise.resolve();
		}
		const reason = this.rejectControl.value.trim();
		return this.runAction('reject', (user, cr) => this.api.reject(user, cr.id, new Date().toISOString(), reason));
	}

	/** Error text for the reason, shown once the field was touched (blur) or a reject was attempted. */
	get reasonError(): string | null {
		const control = this.rejectControl;
		return control.touched && control.invalid ? rejectReasonError(control.errors) : null;
	}

	/** "Enter a reason to reject." under a blank, untouched reason: says why Reject is disabled, without an error tone. */
	get reasonHint(): string | null {
		return rejectReasonHint(this.rejectControl.value, this.rejectControl.touched);
	}

	/** Ids of the texts that describe the reason field: the hint or the error (at most one shows), and the character counter. */
	get reasonDescribedBy(): string {
		if (this.reasonError) return 'cr-reject-reason-error cr-reject-reason-count';
		return this.reasonHint ? 'cr-reject-reason-hint cr-reject-reason-count' : 'cr-reject-reason-count';
	}

	/**
	 * The one path every action takes: guard, call, then apply the outcome unless it is stale.
	 * A new action (say "Return to draft") is a button plus a method that calls this.
	 */
	private async runAction(kind: ActionKind, call: (user: ReqUser, cr: CrDetail) => Promise<CrDetail>): Promise<void> {
		const cr = this.detail;
		// Guarded here, not only by the disabled button: a double click or a direct call must not
		// send a second request (the mock API happily approves an APPROVED CR again).
		if (!cr || this.actionsLocked) return;
		const seq = this.loadSeq; // a later load (another CR, or a reload) makes this result stale
		this.action = { status: 'submitting', kind };
		this.rejectControl.disable();
		try {
			const updated = await call(this.session.user, cr);
			if (seq !== this.loadSeq) {
				// The user moved on: this pane now shows something else, so leave its state and messages
				// alone. But the server did change the CR, and the list must still hear about it (QA-006).
				this.changed.emit(updated);
				return;
			}
			this.state = { status: 'loaded', data: buildDetailView(updated) };
			this.action = { status: 'succeeded', kind };
			this.focusAfterAction = 'notice';
			this.rejectControl.enable();
			if (kind === 'reject') this.rejectControl.reset();
			this.changed.emit(updated);
		} catch (err) {
			// Even when the user moved on, the failed call may have been applied: afterActionFailed
			// still re-reads it (without touching this pane) so the list can be corrected.
			await this.afterActionFailed(kind, cr, seq, actionErrorMessage(kind, err));
		}
	}

	/**
	 * Decision D4. A failed call does not mean the action did not happen: the API may have written
	 * the change before the response failed (the mock does exactly that with `failNext`). So keep
	 * the CR and the error on screen, keep the actions locked, and re-read the CR to learn the truth.
	 * This uses its own getChangeRequest call, not load(): load() would reset the action state and
	 * replace the CR with a loading message.
	 *
	 * If the user moved on (another CR, or a reload) before or during the re-read, it still runs but
	 * only to tell the list: this pane's state and messages are no longer about this CR (QA-006).
	 */
	private async afterActionFailed(kind: ActionKind, cr: CrDetail, seq: number, message: string): Promise<void> {
		const isCurrent = (): boolean => seq === this.loadSeq;
		if (isCurrent()) this.action = { status: 'reconciling', kind, message }; // the reason field stays disabled
		const user = this.session.user;
		let fresh: CrDetail;
		try {
			fresh = await this.api.getChangeRequest(user, cr.id);
		} catch {
			if (!isCurrent()) return; // nothing learned; opening the CR again shows (and emits) its real state
			// We cannot tell whether the action was applied, and the CR on screen may be stale.
			// Stay locked; the user reloads (load() resets the action state) before trying again.
			this.action = { status: 'unconfirmed', kind, message };
			this.focusAfterAction = 'reload'; // the only control that still works
			return;
		}
		const outcome = reconcileOutcome(kind, cr, fresh, user.id);
		if (!isCurrent()) {
			if (outcome !== null) this.changed.emit(fresh); // the CR changed: the list must not keep the old status
			return;
		}

		this.state = { status: 'loaded', data: buildDetailView(fresh) };
		this.rejectControl.enable();
		if (outcome === null) {
			// Unchanged: the action really did not happen, so a retry is safe. The typed reason is kept.
			this.action = { status: 'failed', kind, message };
			this.focusAfterAction = kind; // back on the button the user used, so a retry is one key away
			return;
		}
		// The CR changed: show its real state as after a success, and tell the shell so the list refreshes.
		this.action = { status: 'reconciled', kind, message: outcome.message, tone: outcome.tone };
		this.focusAfterAction = 'notice';
		if (kind === 'reject') this.rejectControl.reset();
		this.changed.emit(fresh);
	}
}
