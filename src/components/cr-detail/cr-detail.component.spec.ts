import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { details, users } from '../../api/fixtures';
import { CrDetail, ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function render(user: ReqUser, id: string): Promise<ComponentFixture<CrDetailComponent>> {
	TestBed.configureTestingModule({
		imports: [CrDetailComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrDetailComponent);
	fixture.componentInstance.id = id;
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded state
	return fixture;
}

describe('CrDetailComponent', () => {
	it('loads and renders the change request title', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Add 1 unit of SKU-A');
	});

	it('emits the loaded CR on every successful load, so the list can catch up with a newer copy', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const emitted: CrDetail[] = [];
		fixture.componentInstance.changed.subscribe((cr) => emitted.push(cr));

		await fixture.componentInstance.load();

		expect(emitted).toEqual([details['CR-1']]);
	});

	it('emits nothing when a load fails', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const emitted: CrDetail[] = [];
		fixture.componentInstance.changed.subscribe((cr) => emitted.push(cr));
		TestBed.inject(CrApiService).failNext = true;

		await fixture.componentInstance.load();

		expect(emitted).toEqual([]);
	});

	it('disables Approve for a read-only viewer on a pending CR', async () => {
		const fixture = await render(users.viewer, 'CR-1'); // viewer: cr_r_o only; CR-1 is PENDING_APPROVAL
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
	});
});

describe('CrDetailComponent load error', () => {
	it('shows Retry on a failed load, and Retry keeps focus in the pane until the CR is shown', async () => {
		TestBed.configureTestingModule({
			imports: [CrDetailComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		TestBed.inject(CrApiService).failNext = true;
		const fixture = TestBed.createComponent(CrDetailComponent);
		fixture.componentInstance.id = 'CR-1';
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		const el: HTMLElement = fixture.nativeElement;
		expect(el.querySelector('.cr-detail__error')?.textContent).toContain('Network error');
		const retry = el.querySelector('.cr-detail__retry') as HTMLButtonElement;
		retry.focus();
		retry.click();
		fixture.detectChanges();
		const region = el.querySelector('.cr-detail');
		expect(document.activeElement).toBe(region);
		expect(region?.getAttribute('aria-busy')).toBe('true');

		await flush();
		fixture.detectChanges();
		expect(el.querySelector('.cr-detail__header h2')?.textContent).toContain('Add 1 unit of SKU-A');
		expect(document.activeElement).toBe(region);
		expect(region?.getAttribute('aria-busy')).toBe('false');
	});
});

describe('CrDetailComponent permission gating', () => {
	const approveButton = (fixture: ComponentFixture<CrDetailComponent>): HTMLButtonElement =>
		fixture.nativeElement.querySelector('.cr-actions__approve');
	const rejectForm = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement | null =>
		fixture.nativeElement.querySelector('.cr-actions__reject');

	it('enables Approve and shows the reject form for an org approver on a pending CR', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(approveButton(fixture).disabled).toBe(false);
		expect(rejectForm(fixture)).not.toBeNull();
	});

	it('disables Approve and hides the reject form for a read-only viewer', async () => {
		const fixture = await render(users.viewer, 'CR-1');
		expect(approveButton(fixture).disabled).toBe(true);
		expect(rejectForm(fixture)).toBeNull();
	});

	it('disables Approve and hides the reject form for an approver on an already-applied CR', async () => {
		const fixture = await render(users.approver, 'CR-2'); // CR-2 is APPLIED
		expect(approveButton(fixture).disabled).toBe(true);
		expect(rejectForm(fixture)).toBeNull();
	});
});

/** Hosts the detail through a real [id] binding, the way the app shell does, so ngOnChanges fires. */
@Component({
	standalone: true,
	imports: [CrDetailComponent],
	template: '<app-cr-detail [id]="id"></app-cr-detail>',
})
class HostComponent {
	id = 'CR-1';
}

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (error: Error) => void;
}

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

/**
 * A call that fails like the mock API does: from a timer, after the caller has attached its handler.
 * (`mockRejectedValue` hands back an already-rejected zone promise, which zone.js reports as unhandled
 * before a native `await` gets to it.) The store is not touched, so the action really did not happen.
 */
function failLater(): Promise<never> {
	return new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Network error')), 0));
}

describe('CrDetailComponent when the id changes', () => {
	async function renderHost(user: ReqUser = users.approver) {
		TestBed.configureTestingModule({
			imports: [HostComponent],
			providers: [{ provide: SessionService, useValue: { user } }],
		});
		await TestBed.compileComponents();
		const api = TestBed.inject(CrApiService);
		const host = TestBed.createComponent(HostComponent);
		const detail = (): CrDetailComponent => host.debugElement.query(By.directive(CrDetailComponent)).componentInstance;
		const title = (): string | undefined => host.nativeElement.querySelector('.cr-detail__header h2')?.textContent?.trim();
		return { host, api, detail, title };
	}

	it('loads once on first render, then loads the new CR when the id changes', async () => {
		const { host, api, title } = await renderHost();
		const spy = jest.spyOn(api, 'getChangeRequest');
		host.detectChanges();
		await flush();
		host.detectChanges();
		expect(spy).toHaveBeenCalledTimes(1); // ngOnInit only; the first ngOnChanges does not double-load
		expect(title()).toBe('Add 1 unit of SKU-A');

		host.componentInstance.id = 'CR-2';
		host.detectChanges();
		expect(host.nativeElement.querySelector('.cr-detail__loading')).not.toBeNull();
		await flush();
		host.detectChanges();
		expect(spy).toHaveBeenCalledTimes(2);
		expect(spy).toHaveBeenLastCalledWith(users.approver, 'CR-2');
		expect(title()).toBe('Replace SKU-B supplier');
	});

	it('ignores a slow first response that arrives after the second one', async () => {
		const { host, api, title } = await renderHost();
		const pending: Record<string, Deferred<CrDetail>> = { 'CR-1': deferred(), 'CR-2': deferred() };
		jest.spyOn(api, 'getChangeRequest').mockImplementation((_user, id) => pending[id].promise);

		host.detectChanges(); // starts the CR-1 load
		host.componentInstance.id = 'CR-2';
		host.detectChanges(); // starts the CR-2 load while CR-1 is still in flight

		pending['CR-2'].resolve({ ...details['CR-2'] });
		await flush();
		host.detectChanges();
		expect(title()).toBe('Replace SKU-B supplier');

		pending['CR-1'].resolve({ ...details['CR-1'] }); // the stale response finally arrives
		await flush();
		host.detectChanges();
		expect(title()).toBe('Replace SKU-B supplier');
	});

	it('ignores a slow first failure that arrives after the second response', async () => {
		const { host, api, detail, title } = await renderHost();
		const pending: Record<string, Deferred<CrDetail>> = { 'CR-1': deferred(), 'CR-2': deferred() };
		jest.spyOn(api, 'getChangeRequest').mockImplementation((_user, id) => pending[id].promise);

		host.detectChanges();
		host.componentInstance.id = 'CR-2';
		host.detectChanges();
		pending['CR-2'].resolve({ ...details['CR-2'] });
		await flush();
		pending['CR-1'].reject(new Error('Network error'));
		await flush();
		host.detectChanges();

		expect(detail().state.status).toBe('loaded');
		expect(host.nativeElement.querySelector('.cr-detail__error')).toBeNull();
		expect(title()).toBe('Replace SKU-B supplier');
	});

	it('clears the action error and the rejection reason when switching CR', async () => {
		const { host, detail } = await renderHost();
		host.detectChanges();
		await flush();
		host.detectChanges();

		detail().rejectControl.setValue('Too expensive');
		detail().action = { status: 'failed', kind: 'approve', message: "Couldn't approve this change request: Network error" };
		host.componentInstance.id = 'CR-2';
		host.detectChanges();

		expect(detail().rejectControl.value).toBe('');
		expect(detail().actionError).toBeUndefined();
	});

	it('keeps a late approve result out of the pane after a CR switch, but still emits it for the list', async () => {
		const { host, api, detail, title } = await renderHost();
		host.detectChanges();
		await flush();
		host.detectChanges();
		const pending = deferred<CrDetail>();
		jest.spyOn(api, 'approve').mockReturnValue(pending.promise);
		const emitted: CrDetail[] = [];
		detail().changed.subscribe((cr) => emitted.push(cr));

		(host.nativeElement.querySelector('.cr-actions__approve') as HTMLButtonElement).click();
		host.detectChanges();
		host.componentInstance.id = 'CR-2';
		host.detectChanges();
		await flush();
		host.detectChanges();
		expect(title()).toBe('Replace SKU-B supplier');

		const late: CrDetail = { ...details['CR-1'], status: 'APPROVED' };
		pending.resolve(late); // the late CR-1 result
		await flush();
		host.detectChanges();

		expect(title()).toBe('Replace SKU-B supplier');
		expect(detail().action).toEqual({ status: 'idle' });
		expect(host.nativeElement.querySelector('.cr-actions__success')?.textContent?.trim()).toBe('');
		expect(host.nativeElement.querySelector('.cr-actions__success')?.hasAttribute('data-tone')).toBe(false);
		expect(host.nativeElement.querySelector('.cr-actions__success')?.classList).toContain('callout--empty'); // takes no room
		expect(emitted.filter((cr) => cr.id === 'CR-1')).toEqual([late]); // QA-006: the server applied it; the list must hear it
	});
});

describe('CrDetailComponent Approve and Reject', () => {
	const el = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement => fixture.nativeElement;
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
	const approveBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__approve') as HTMLButtonElement;
	const rejectBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reject-btn') as HTMLButtonElement;
	const reasonBox = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reason') as HTMLTextAreaElement;
	const typeReason = (fixture: ComponentFixture<CrDetailComponent>, value: string) => {
		reasonBox(fixture).value = value;
		reasonBox(fixture).dispatchEvent(new Event('input'));
		fixture.detectChanges();
	};

	it('approves: shows the new status and timeline entry, announces success, emits changed and disables actions', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const emitted: CrDetail[] = [];
		fixture.componentInstance.changed.subscribe((cr) => emitted.push(cr));

		approveBtn(fixture).click();
		await flush();
		fixture.detectChanges();

		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Approved');
		const actions = Array.from(el(fixture).querySelectorAll('.cr-timeline__entry')).map((e) => e.getAttribute('data-action'));
		expect(actions).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL', 'APPROVE']);
		expect(text(el(fixture).querySelector('.cr-actions__success'))).toBe('Change request approved.');
		expect(el(fixture).querySelector('.cr-actions__success')?.getAttribute('role')).toBe('status');
		expect(el(fixture).querySelector('.cr-actions__success')?.getAttribute('data-tone')).toBe('success');
		expect(el(fixture).querySelector('.cr-actions__success')?.classList).not.toContain('callout--empty');
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(el(fixture).querySelector('.cr-actions__reject')).toBeNull();
		expect(emitted.map((cr) => cr.status)).toEqual(['APPROVED']);
	});

	it('sends only one request when approve() is called twice while the first is in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const pending = deferred<CrDetail>();
		const spy = jest.spyOn(api, 'approve').mockReturnValue(pending.promise);

		void fixture.componentInstance.approve();
		void fixture.componentInstance.approve();
		pending.resolve({ ...details['CR-1'], status: 'APPROVED' });
		await flush();

		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy).toHaveBeenCalledWith(users.approver, 'CR-1', expect.any(String));
	});

	it('shows busy labels and disables both actions and the reason while a slow approve is in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const pending = deferred<CrDetail>();
		jest.spyOn(TestBed.inject(CrApiService), 'approve').mockReturnValue(pending.promise);
		typeReason(fixture, 'Too expensive');

		approveBtn(fixture).click();
		fixture.detectChanges();

		expect(text(approveBtn(fixture))).toBe('Approving…');
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(rejectBtn(fixture).disabled).toBe(true);
		expect(reasonBox(fixture).disabled).toBe(true);
		expect(el(fixture).querySelector('.cr-actions')?.getAttribute('aria-busy')).toBe('true');

		pending.resolve({ ...details['CR-1'], status: 'APPROVED' });
		await flush();
		fixture.detectChanges();
		expect(el(fixture).querySelector('.cr-actions')?.getAttribute('aria-busy')).toBe('false');
	});

	it('shows "Rejecting…" on the Reject button while a reject is in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		jest.spyOn(TestBed.inject(CrApiService), 'reject').mockReturnValue(deferred<CrDetail>().promise);
		typeReason(fixture, 'Too expensive');

		rejectBtn(fixture).click();
		fixture.detectChanges();

		expect(text(rejectBtn(fixture))).toBe('Rejecting…');
		expect(text(approveBtn(fixture))).toBe('Approve');
		expect(approveBtn(fixture).disabled).toBe(true);
	});

	// These two fail WITHOUT writing to the store (unlike failNext), so the re-read finds the CR unchanged.
	it('on a failed approve shows the error, keeps the CR on screen and re-enables the actions with the reason kept', async () => {
		const fixture = await render(users.approver, 'CR-1');
		typeReason(fixture, 'Too expensive');
		jest.spyOn(TestBed.inject(CrApiService), 'approve').mockImplementation(failLater);

		approveBtn(fixture).click();
		await flush(); // the approve fails
		await flush(); // the re-read finds the CR unchanged
		fixture.detectChanges();

		const error = el(fixture).querySelector('.cr-actions__error');
		expect(text(error)).toBe("Couldn't approve this change request: Network error");
		expect(error?.getAttribute('role')).toBe('alert');
		expect(text(el(fixture).querySelector('.cr-detail__header h2'))).toBe('Add 1 unit of SKU-A');
		expect(approveBtn(fixture).disabled).toBe(false);
		expect(text(approveBtn(fixture))).toBe('Approve');
		expect(reasonBox(fixture).disabled).toBe(false);
		expect(reasonBox(fixture).value).toBe('Too expensive');
		expect(rejectBtn(fixture).disabled).toBe(false);
	});

	it('on a failed reject keeps the typed reason so the user can retry', async () => {
		const fixture = await render(users.approver, 'CR-1');
		typeReason(fixture, 'Too expensive');
		jest.spyOn(TestBed.inject(CrApiService), 'reject').mockImplementation(failLater);

		rejectBtn(fixture).click();
		await flush();
		await flush();
		fixture.detectChanges();

		expect(text(el(fixture).querySelector('.cr-actions__error'))).toBe("Couldn't reject this change request: Network error");
		expect(reasonBox(fixture).value).toBe('Too expensive');
		expect(rejectBtn(fixture).disabled).toBe(false);
	});

	it('rejects with the trimmed reason, shows the new status and clears the reason', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const spy = jest.spyOn(TestBed.inject(CrApiService), 'reject');
		typeReason(fixture, '  Too expensive  ');

		rejectBtn(fixture).click();
		await flush();
		fixture.detectChanges();

		expect(spy).toHaveBeenCalledWith(users.approver, 'CR-1', expect.any(String), 'Too expensive');
		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Rejected');
		expect(text(el(fixture).querySelector('.cr-actions__success'))).toBe('Change request rejected.');
		expect(fixture.componentInstance.rejectControl.value).toBe('');
		const last = Array.from(el(fixture).querySelectorAll('.cr-timeline__entry')).pop();
		expect(text(last?.querySelector('.cr-timeline__note'))).toBe(': Too expensive');
	});

	it('does not call the API when a read-only viewer triggers approve() or reject() directly', async () => {
		const fixture = await render(users.viewer, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const approveSpy = jest.spyOn(api, 'approve');
		const rejectSpy = jest.spyOn(api, 'reject');
		fixture.componentInstance.rejectControl.setValue('Too expensive');

		await fixture.componentInstance.approve();
		await fixture.componentInstance.reject();

		expect(approveSpy).not.toHaveBeenCalled();
		expect(rejectSpy).not.toHaveBeenCalled();
		expect(fixture.componentInstance.action).toEqual({ status: 'idle' });
	});

	it('does not call the API when approve() is called on a CR that is not pending approval', async () => {
		const fixture = await render(users.approver, 'CR-2'); // APPLIED
		const spy = jest.spyOn(TestBed.inject(CrApiService), 'approve');
		await fixture.componentInstance.approve();
		expect(spy).not.toHaveBeenCalled();
	});
});

describe('CrDetailComponent diff, totals and timeline', () => {
	const el = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement => fixture.nativeElement;
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
	const diffRows = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement[] =>
		Array.from(el(fixture).querySelectorAll('.cr-diff__row'));

	it('renders CR-1 as a quantity change on SKU-A and an unchanged SKU-B, with line totals', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const [skuA, skuB] = diffRows(fixture);
		expect(diffRows(fixture).map((r) => r.getAttribute('data-kind'))).toEqual(['changed', 'unchanged']);
		expect(text(skuA.querySelector('.cr-diff__before'))).toBe('10 × USD 500.00 = USD 5,000.00');
		expect(text(skuA.querySelector('.cr-diff__after'))).toBe('11 × USD 500.00 = USD 5,500.00 Quantity changed from 10 to 11.');
		expect(skuA.querySelector('.cr-diff__after .cr-diff__qty')?.classList).toContain('cr-diff__field--changed');
		expect(skuA.querySelector('.cr-diff__after .cr-diff__price')?.classList).not.toContain('cr-diff__field--changed');
		expect(skuB.querySelectorAll('.cr-diff__field--changed').length).toBe(0);
	});

	it('announces which field changed in visually hidden text, and nothing for unchanged rows', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const [skuA, skuB] = diffRows(fixture);
		const sr = Array.from(skuA.querySelectorAll('.cr-diff__sr-change'));
		expect(sr.map(text)).toEqual(['Quantity changed from 10 to 11.']);
		expect(sr[0].classList).toContain('visually-hidden');
		expect(skuB.querySelectorAll('.cr-diff__sr-change').length).toBe(0);
	});

	it('announces a unit price change with formatted amounts', async () => {
		TestBed.configureTestingModule({
			imports: [CrDetailComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const cr1 = details['CR-1'];
		const repriced: CrDetail = {
			...cr1,
			proposedLineItems: [cr1.baselineLineItems[0], { ...cr1.baselineLineItems[1], unitPrice: 120 }],
		};
		jest.spyOn(TestBed.inject(CrApiService), 'getChangeRequest').mockResolvedValue(repriced);
		const fixture = TestBed.createComponent(CrDetailComponent);
		fixture.componentInstance.id = 'CR-1';
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		const skuB = diffRows(fixture).find((row) => text(row.querySelector('.cr-diff__sku')) === 'SKU-B') as HTMLElement;
		expect(skuB.querySelector('.cr-diff__after .cr-diff__price')?.classList).toContain('cr-diff__field--changed');
		expect(Array.from(skuB.querySelectorAll('.cr-diff__sr-change')).map(text)).toEqual([
			'Unit price changed from USD 100.00 to USD 120.00.',
		]);
	});

	it('renders the CR-2 description change as before and after text', async () => {
		const fixture = await render(users.approver, 'CR-2');
		const [row] = diffRows(fixture);
		expect(diffRows(fixture).length).toBe(1);
		expect(row.getAttribute('data-kind')).toBe('changed');
		expect(text(row.querySelector('.cr-diff__description del'))).toBe('Widget B');
		expect(text(row.querySelector('.cr-diff__description ins'))).toBe('Widget B (new supplier)');
	});

	it('hides the decorative arrows from screen readers and says "changed to" in words', async () => {
		const fixture = await render(users.approver, 'CR-2');
		const arrows = Array.from(el(fixture).querySelectorAll('.cr-stat__arrow, .cr-diff__arrow'));
		expect(arrows.length).toBe(2);
		arrows.forEach((arrow) => expect(arrow.getAttribute('aria-hidden')).toBe('true'));
		expect(text(el(fixture).querySelector('.cr-diff__description .visually-hidden'))).toBe('changed to');
	});

	it('renders CR-3 as a single unchanged line', async () => {
		const fixture = await render(users.approver, 'CR-3');
		expect(diffRows(fixture).map((r) => r.getAttribute('data-kind'))).toEqual(['unchanged']);
	});

	it('shows CR-1 totals and a signed delta in the header and the totals row', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(text(el(fixture).querySelector('.cr-detail__totals'))).toBe('USD 8,000.00 → USD 8,500.00 (Δ +USD 500.00)');
		expect(text(el(fixture).querySelector('.cr-diff__baseline-total'))).toBe('USD 8,000.00');
		expect(text(el(fixture).querySelector('.cr-diff__proposed-total'))).toBe('USD 8,500.00');
	});

	it("shows each line's signed difference, and the total difference in the totals row", async () => {
		const fixture = await render(users.approver, 'CR-1');
		const deltas = diffRows(fixture).map((r) => text(r.querySelector('.cr-diff__line-delta')));
		expect(deltas).toEqual(['+USD 500.00', 'USD 0.00']);
		expect(diffRows(fixture).map((r) => r.querySelector('.cr-diff__line-delta')?.getAttribute('data-sign'))).toEqual(['up', 'zero']);
		expect(text(el(fixture).querySelector('.cr-diff__delta-total'))).toBe('+USD 500.00');
		expect(el(fixture).querySelector('.cr-diff__line-delta')?.getAttribute('data-label')).toBe('Difference');
	});

	it('shows the full line total as the difference of an added or removed line', async () => {
		TestBed.configureTestingModule({
			imports: [CrDetailComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const cr1 = details['CR-1'];
		const swapped: CrDetail = {
			...cr1,
			proposedLineItems: [cr1.proposedLineItems[0], { sku: 'SKU-N', description: 'New', quantity: 2, unitPrice: 75 }],
		};
		jest.spyOn(TestBed.inject(CrApiService), 'getChangeRequest').mockResolvedValue(swapped);
		const fixture = TestBed.createComponent(CrDetailComponent);
		fixture.componentInstance.id = 'CR-1';
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		const bySku = (sku: string) => diffRows(fixture).find((r) => text(r.querySelector('.cr-diff__sku')) === sku);
		expect(text(bySku('SKU-B')?.querySelector('.cr-diff__line-delta'))).toBe('\u2212USD 3,000.00');
		expect(text(bySku('SKU-N')?.querySelector('.cr-diff__line-delta'))).toBe('+USD 150.00');
	});

	it('shows an unsigned zero delta for CR-2', async () => {
		const fixture = await render(users.approver, 'CR-2');
		expect(text(el(fixture).querySelector('.cr-detail__delta'))).toBe('(Δ USD 0.00)');
	});

	it('renders the CR-1 timeline oldest-first with machine-readable and UTC display times', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const entries = Array.from(el(fixture).querySelectorAll('.cr-timeline__entry'));
		expect(entries.map((e) => e.getAttribute('data-action'))).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
		expect(text(entries[0].querySelector('.cr-timeline__action'))).toBe('Created');
		const time = entries[0].querySelector('time');
		expect(time?.getAttribute('datetime')).toBe('2026-03-02T09:00:00.000Z');
		expect(text(time)).toBe('2 Mar 2026, 09:00 UTC');
	});

	it('builds the view once per load, so change detection reuses the same rows and DOM nodes', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const diffBefore = fixture.componentInstance.diff;
		const firstRowBefore = diffRows(fixture)[0];
		fixture.detectChanges();
		expect(fixture.componentInstance.diff).toBe(diffBefore);
		expect(diffRows(fixture)[0]).toBe(firstRowBefore);
	});
});

describe('CrDetailComponent rejection reason', () => {
	const el = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement => fixture.nativeElement;
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
	const rejectBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reject-btn') as HTMLButtonElement;
	const reasonBox = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reason') as HTMLTextAreaElement;
	const reasonError = (fixture: ComponentFixture<CrDetailComponent>) => el(fixture).querySelector('.cr-actions__reason-error');
	const typeReason = (fixture: ComponentFixture<CrDetailComponent>, value: string) => {
		reasonBox(fixture).value = value;
		reasonBox(fixture).dispatchEvent(new Event('input'));
		fixture.detectChanges();
	};
	const blurReason = (fixture: ComponentFixture<CrDetailComponent>) => {
		reasonBox(fixture).dispatchEvent(new Event('blur'));
		fixture.detectChanges();
	};

	it('disables Reject until a non-blank reason is entered', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(rejectBtn(fixture).disabled).toBe(true);
		typeReason(fixture, '   ');
		expect(rejectBtn(fixture).disabled).toBe(true);
		typeReason(fixture, 'Too expensive');
		expect(rejectBtn(fixture).disabled).toBe(false);
	});

	it('shows no error while typing, and the error once a blank reason is blurred', async () => {
		const fixture = await render(users.approver, 'CR-1');
		typeReason(fixture, '   ');
		expect(reasonError(fixture)).toBeNull();
		expect(reasonBox(fixture).getAttribute('aria-invalid')).toBeNull();

		blurReason(fixture);
		expect(text(reasonError(fixture))).toBe('Enter a reason for rejecting this change request.');
		expect(reasonBox(fixture).getAttribute('aria-invalid')).toBe('true');
		expect(reasonBox(fixture).getAttribute('aria-describedby')).toBe('cr-reject-reason-error cr-reject-reason-count');
		expect(reasonError(fixture)?.id).toBe('cr-reject-reason-error');
	});

	it('does not call the API for a whitespace-only reason, and shows the error after the attempt', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const spy = jest.spyOn(TestBed.inject(CrApiService), 'reject');
		typeReason(fixture, '  \n ');

		await fixture.componentInstance.reject();
		fixture.detectChanges();

		expect(spy).not.toHaveBeenCalled();
		expect(text(reasonError(fixture))).toBe('Enter a reason for rejecting this change request.');
	});

	it('counts characters and rejects a reason over 500 characters', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const counter = () => el(fixture).querySelector('#cr-reject-reason-count');
		expect(text(counter())).toBe('0 / 500 characters');
		expect(reasonBox(fixture).getAttribute('aria-describedby')).toBe('cr-reject-reason-hint cr-reject-reason-count');

		typeReason(fixture, 'x'.repeat(500));
		expect(text(counter())).toBe('500 / 500 characters');
		expect(rejectBtn(fixture).disabled).toBe(false);

		typeReason(fixture, 'x'.repeat(501));
		blurReason(fixture);
		expect(text(counter())).toBe('501 / 500 characters');
		expect(counter()?.classList).toContain('cr-actions__reason-count--over');
		expect(rejectBtn(fixture).disabled).toBe(true);
		expect(text(reasonError(fixture))).toBe('Keep the reason to 500 characters or fewer.');
	});

	it('explains why Reject is disabled with a neutral hint tied to the empty, untouched field', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const hint = el(fixture).querySelector('.cr-actions__reason-hint');
		expect(text(hint)).toBe('Enter a reason to reject.');
		expect(hint?.id).toBe('cr-reject-reason-hint');
		expect(hint?.getAttribute('role')).toBeNull(); // not an alert: nothing went wrong yet
		expect(reasonBox(fixture).getAttribute('aria-describedby')).toContain('cr-reject-reason-hint');
		expect(rejectBtn(fixture).disabled).toBe(true);
		expect(reasonError(fixture)).toBeNull();
	});

	it('keeps the hint for a whitespace-only reason, and drops it once there is text', async () => {
		const fixture = await render(users.approver, 'CR-1');
		typeReason(fixture, '   ');
		expect(el(fixture).querySelector('.cr-actions__reason-hint')).not.toBeNull();
		typeReason(fixture, 'Too expensive');
		expect(el(fixture).querySelector('.cr-actions__reason-hint')).toBeNull();
		expect(reasonBox(fixture).getAttribute('aria-describedby')).toBe('cr-reject-reason-count');
	});

	it('replaces the hint with the error once a blank reason is blurred', async () => {
		const fixture = await render(users.approver, 'CR-1');
		blurReason(fixture);
		expect(el(fixture).querySelector('.cr-actions__reason-hint')).toBeNull();
		expect(text(reasonError(fixture))).toBe('Enter a reason for rejecting this change request.');
		expect(reasonBox(fixture).getAttribute('aria-describedby')).toBe('cr-reject-reason-error cr-reject-reason-count');
	});

	it('clears the reason and its error state after a successful reject', async () => {
		const fixture = await render(users.approver, 'CR-1');
		typeReason(fixture, 'Too expensive');
		blurReason(fixture);

		rejectBtn(fixture).click();
		await flush();
		fixture.detectChanges();

		expect(fixture.componentInstance.rejectControl.value).toBe('');
		expect(fixture.componentInstance.rejectControl.touched).toBe(false);
		expect(fixture.componentInstance.reasonError).toBeNull();
	});
});

describe('CrDetailComponent reason when actions are unavailable', () => {
	const approveBtn = (fixture: ComponentFixture<CrDetailComponent>): HTMLButtonElement =>
		fixture.nativeElement.querySelector('.cr-actions__approve');
	const reason = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement | null =>
		fixture.nativeElement.querySelector('.cr-actions__unavailable');
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

	it('tells a read-only viewer they have view-only access, linked to the disabled Approve', async () => {
		const fixture = await render(users.viewer, 'CR-1');
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(text(reason(fixture))).toBe('You have view-only access to this change request.');
		expect(approveBtn(fixture).getAttribute('aria-describedby')).toBe('cr-actions-unavailable');
		expect(reason(fixture)?.id).toBe('cr-actions-unavailable');
	});

	it('names the status when an approver opens a CR that is not pending approval', async () => {
		const applied = await render(users.approver, 'CR-2');
		expect(text(reason(applied))).toBe('Only change requests pending approval can be approved or rejected. This one is Applied.');
		expect(approveBtn(applied).getAttribute('aria-describedby')).toBe('cr-actions-unavailable');
	});

	it('shows no reason and no aria-describedby when the approver can act', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(reason(fixture)).toBeNull();
		expect(approveBtn(fixture).getAttribute('aria-describedby')).toBeNull();
	});

	it('after a successful approve shows only the success notice, which also describes the disabled Approve', async () => {
		const fixture = await render(users.approver, 'CR-1');
		approveBtn(fixture).click();
		await flush();
		fixture.detectChanges();
		expect(reason(fixture)).toBeNull();
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(approveBtn(fixture).getAttribute('aria-describedby')).toBe('cr-actions-success');
		expect(text(fixture.nativeElement.querySelector('#cr-actions-success'))).toBe('Change request approved.');
	});

	it('after a successful reject shows only the success notice', async () => {
		const fixture = await render(users.approver, 'CR-1');
		fixture.componentInstance.rejectControl.setValue('Too expensive');
		await fixture.componentInstance.reject();
		fixture.detectChanges();
		expect(reason(fixture)).toBeNull();
		expect(text(fixture.nativeElement.querySelector('.cr-actions__success'))).toBe('Change request rejected.');
	});

	it('after a failed approve that turned out to be applied shows only the reconciled notice', async () => {
		const fixture = await render(users.approver, 'CR-1');
		TestBed.inject(CrApiService).failNext = true; // the mock applies the approve, then rejects the call
		approveBtn(fixture).click();
		await flush();
		await flush();
		fixture.detectChanges();
		expect(text(fixture.nativeElement.querySelector('.cr-actions__success'))).toBe(
			'Your approval went through, even though the response reported an error.',
		);
		expect(reason(fixture)).toBeNull();
	});

	it('shows the status reason again when the decided CR is loaded afresh', async () => {
		const fixture = await render(users.approver, 'CR-1');
		approveBtn(fixture).click();
		await flush();
		fixture.detectChanges();

		await fixture.componentInstance.load();
		fixture.detectChanges();

		expect(text(reason(fixture))).toBe('Only change requests pending approval can be approved or rejected. This one is Approved.');
		expect(approveBtn(fixture).getAttribute('aria-describedby')).toBe('cr-actions-unavailable');
	});
});

describe('CrDetailComponent after a failed action (re-read and reconcile, decision D4)', () => {
	const el = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement => fixture.nativeElement;
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
	const approveBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__approve') as HTMLButtonElement;
	const rejectBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reject-btn') as HTMLButtonElement;
	const reasonBox = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reason') as HTMLTextAreaElement;
	const typeReason = (fixture: ComponentFixture<CrDetailComponent>, value: string) => {
		reasonBox(fixture).value = value;
		reasonBox(fixture).dispatchEvent(new Event('input'));
		fixture.detectChanges();
	};
	const checking = (fixture: ComponentFixture<CrDetailComponent>) => text(el(fixture).querySelector('.cr-actions__checking'));
	const settle = async (fixture: ComponentFixture<CrDetailComponent>) => {
		await flush(); // the action call settles
		await flush(); // the re-read settles
		fixture.detectChanges();
	};

	it('approve fails after the API applied it: shows Approved, says so honestly, emits changed and offers no retry', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const approveSpy = jest.spyOn(api, 'approve');
		const readSpy = jest.spyOn(api, 'getChangeRequest');
		const emitted: CrDetail[] = [];
		fixture.componentInstance.changed.subscribe((cr) => emitted.push(cr));
		api.failNext = true; // the mock writes APPROVED to its store, then rejects the call

		approveBtn(fixture).click();
		await settle(fixture);

		expect(approveSpy).toHaveBeenCalledTimes(1);
		expect(readSpy).toHaveBeenCalledTimes(1);
		expect(readSpy).toHaveBeenCalledWith(users.approver, 'CR-1');
		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Approved');
		expect(text(el(fixture).querySelector('.cr-actions__success'))).toBe(
			'Your approval went through, even though the response reported an error.',
		);
		expect(el(fixture).querySelector('.cr-actions__success')?.getAttribute('data-tone')).toBe('success');
		expect(el(fixture).querySelector('.cr-actions__error')).toBeNull();
		expect(checking(fixture)).toBe('');
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(el(fixture).querySelector('.cr-actions__reject')).toBeNull();
		expect(emitted.map((cr) => cr.status)).toEqual(['APPROVED']);
		const actions = Array.from(el(fixture).querySelectorAll('.cr-timeline__entry')).map((e) => e.getAttribute('data-action'));
		expect(actions).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL', 'APPROVE']); // exactly one APPROVE

		await fixture.componentInstance.approve(); // a direct call is refused too
		expect(approveSpy).toHaveBeenCalledTimes(1);
	});

	it('reject fails after the API applied it: shows Rejected and clears the reason', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		typeReason(fixture, 'Too expensive');
		api.failNext = true;

		rejectBtn(fixture).click();
		await settle(fixture);

		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Rejected');
		expect(text(el(fixture).querySelector('.cr-actions__success'))).toBe(
			'Your rejection went through, even though the response reported an error.',
		);
		expect(fixture.componentInstance.rejectControl.value).toBe('');
		expect(fixture.componentInstance.rejectControl.enabled).toBe(true);
	});

	it('approve fails and someone else had rejected the CR: says so in a neutral info tone, not as a success', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const before = details['CR-1'];
		const rejectedByOther: CrDetail = {
			...before,
			status: 'REJECTED',
			audit: [...before.audit, { action: 'REJECT', byUserId: 'someone-else', at: '2026-12-09T10:00:00.000Z', note: 'Over budget' }],
		};
		jest.spyOn(api, 'approve').mockImplementation(failLater);
		jest.spyOn(api, 'getChangeRequest').mockResolvedValue(rejectedByOther);

		approveBtn(fixture).click();
		await settle(fixture);

		const notice = el(fixture).querySelector('.cr-actions__success');
		expect(text(notice)).toBe('This change request was updated while your request was failing. It is now Rejected.');
		expect(notice?.getAttribute('data-tone')).toBe('info');
		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Rejected');
	});

	it('approve fails and was NOT applied: stays Pending, keeps the error, re-enables the actions, emits nothing', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		jest.spyOn(api, 'approve').mockImplementation(failLater); // the store is untouched
		const emitted: CrDetail[] = [];
		fixture.componentInstance.changed.subscribe((cr) => emitted.push(cr));

		approveBtn(fixture).click();
		await settle(fixture);

		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Pending approval');
		expect(text(el(fixture).querySelector('.cr-actions__error'))).toBe("Couldn't approve this change request: Network error");
		expect(text(el(fixture).querySelector('.cr-actions__success'))).toBe('');
		expect(checking(fixture)).toBe('');
		expect(approveBtn(fixture).disabled).toBe(false);
		expect(emitted).toEqual([]);
	});

	it('keeps the CR, the error and the actions locked while the re-read is in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		typeReason(fixture, 'Too expensive');
		const reread = deferred<CrDetail>();
		jest.spyOn(api, 'approve').mockImplementation(failLater);
		jest.spyOn(api, 'getChangeRequest').mockReturnValue(reread.promise);

		approveBtn(fixture).click();
		await flush();
		fixture.detectChanges();

		expect(text(el(fixture).querySelector('.cr-detail__header h2'))).toBe('Add 1 unit of SKU-A');
		expect(el(fixture).querySelector('.cr-detail__loading')).toBeNull(); // not a full reload
		expect(text(el(fixture).querySelector('.cr-actions__error'))).toBe("Couldn't approve this change request: Network error");
		expect(checking(fixture)).toBe('Checking the latest status…');
		expect(el(fixture).querySelector('.cr-actions__checking')?.getAttribute('role')).toBe('status');
		expect(el(fixture).querySelector('.cr-actions')?.getAttribute('aria-busy')).toBe('true');
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(rejectBtn(fixture).disabled).toBe(true);
		expect(reasonBox(fixture).disabled).toBe(true);
		expect(text(approveBtn(fixture))).toBe('Approve'); // not "Approving…": that call is over

		reread.resolve({ ...details['CR-1'] });
		await flush();
		fixture.detectChanges();
		expect(checking(fixture)).toBe('');
		expect(approveBtn(fixture).disabled).toBe(false);
		expect(reasonBox(fixture).value).toBe('Too expensive');
		expect(reasonBox(fixture).disabled).toBe(false);
	});

	it('refuses a direct approve() or reject() while the re-read is in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const approveSpy = jest.spyOn(api, 'approve').mockImplementation(failLater);
		const rejectSpy = jest.spyOn(api, 'reject');
		jest.spyOn(api, 'getChangeRequest').mockReturnValue(deferred<CrDetail>().promise);
		fixture.componentInstance.rejectControl.setValue('Too expensive');

		void fixture.componentInstance.approve();
		await flush();
		await fixture.componentInstance.approve();
		await fixture.componentInstance.reject();

		expect(approveSpy).toHaveBeenCalledTimes(1);
		expect(rejectSpy).not.toHaveBeenCalled();
	});

	it('when the re-read fails too: keeps the error, says it cannot confirm, stays locked and offers Reload', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		jest.spyOn(api, 'approve').mockImplementation(failLater);
		const readSpy = jest.spyOn(api, 'getChangeRequest').mockImplementationOnce(failLater);
		const emitted: CrDetail[] = [];
		fixture.componentInstance.changed.subscribe((cr) => emitted.push(cr));

		approveBtn(fixture).click();
		await settle(fixture);

		expect(text(el(fixture).querySelector('.cr-actions__error'))).toBe("Couldn't approve this change request: Network error");
		const unconfirmed = el(fixture).querySelector('.cr-actions__unconfirmed');
		expect(unconfirmed?.getAttribute('role')).toBe('alert');
		expect(text(unconfirmed?.querySelector('p'))).toBe("We couldn't confirm the latest status. Reload before trying again.");
		expect(checking(fixture)).toBe('');
		expect(approveBtn(fixture).disabled).toBe(true);
		expect(rejectBtn(fixture).disabled).toBe(true);
		expect(reasonBox(fixture).disabled).toBe(true);
		expect(el(fixture).querySelector('.cr-actions')?.getAttribute('aria-busy')).toBe('false');
		expect(emitted).toEqual([]);

		// Reload is a full load(): it resets the action state and shows the real CR.
		(unconfirmed?.querySelector('.cr-actions__reload') as HTMLButtonElement).click();
		fixture.detectChanges();
		expect(el(fixture).querySelector('.cr-detail__loading')).not.toBeNull();
		await flush();
		fixture.detectChanges();
		expect(readSpy).toHaveBeenCalledTimes(2);
		expect(el(fixture).querySelector('.cr-actions__error')).toBeNull();
		expect(el(fixture).querySelector('.cr-actions__unconfirmed')).toBeNull();
		expect(approveBtn(fixture).disabled).toBe(false);
	});

	it('when failNext hits the approve and the re-read fails as well, Reload shows that the approval was applied', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const realRead = api.getChangeRequest.bind(api);
		jest
			.spyOn(api, 'getChangeRequest')
			.mockImplementationOnce(failLater)
			.mockImplementation((user, id) => realRead(user, id));
		api.failNext = true;

		approveBtn(fixture).click();
		await settle(fixture);
		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Pending approval'); // stale, but locked
		expect(approveBtn(fixture).disabled).toBe(true);

		(el(fixture).querySelector('.cr-actions__reload') as HTMLButtonElement).click();
		await flush();
		fixture.detectChanges();
		expect(text(el(fixture).querySelector('.cr-status'))).toBe('Approved');
		expect(approveBtn(fixture).disabled).toBe(true);
	});
});

describe('CrDetailComponent switching CR during a re-read', () => {
	it('keeps the re-read result of the previous CR out of the pane, but emits it when the CR changed', async () => {
		TestBed.configureTestingModule({
			imports: [HostComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const api = TestBed.inject(CrApiService);
		const host = TestBed.createComponent(HostComponent);
		const detail = (): CrDetailComponent => host.debugElement.query(By.directive(CrDetailComponent)).componentInstance;
		const title = (): string | undefined => host.nativeElement.querySelector('.cr-detail__header h2')?.textContent?.trim();
		host.detectChanges();
		await flush();
		host.detectChanges();

		const reread = deferred<CrDetail>();
		jest.spyOn(api, 'approve').mockImplementation(failLater);
		const realRead = api.getChangeRequest.bind(api);
		jest.spyOn(api, 'getChangeRequest').mockImplementation((user, id) => (id === 'CR-1' ? reread.promise : realRead(user, id)));
		const emitted: CrDetail[] = [];
		detail().changed.subscribe((cr) => emitted.push(cr));

		(host.nativeElement.querySelector('.cr-actions__approve') as HTMLButtonElement).click();
		await flush();
		expect(detail().action.status).toBe('reconciling');

		host.componentInstance.id = 'CR-2';
		host.detectChanges();
		await flush();
		host.detectChanges();
		expect(title()).toBe('Replace SKU-B supplier');

		const fresh: CrDetail = { ...details['CR-1'], status: 'APPROVED' };
		reread.resolve(fresh); // the late CR-1 re-read
		await flush();
		host.detectChanges();

		expect(title()).toBe('Replace SKU-B supplier');
		expect(detail().action).toEqual({ status: 'idle' });
		expect(host.nativeElement.querySelector('.cr-actions__success')?.textContent?.trim()).toBe('');
		expect(host.nativeElement.querySelector('.cr-actions__error')).toBeNull();
		expect(emitted.filter((cr) => cr.id === 'CR-1')).toEqual([fresh]);
	});

	it('runs the re-read after a switch even when the failure arrives late, and emits nothing if the CR is unchanged', async () => {
		TestBed.configureTestingModule({
			imports: [HostComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const api = TestBed.inject(CrApiService);
		const host = TestBed.createComponent(HostComponent);
		const detail = (): CrDetailComponent => host.debugElement.query(By.directive(CrDetailComponent)).componentInstance;
		host.detectChanges();
		await flush();
		host.detectChanges();

		const call = deferred<CrDetail>();
		jest.spyOn(api, 'approve').mockReturnValue(call.promise);
		const readSpy = jest.spyOn(api, 'getChangeRequest');
		const emitted: CrDetail[] = [];
		detail().changed.subscribe((cr) => emitted.push(cr));

		(host.nativeElement.querySelector('.cr-actions__approve') as HTMLButtonElement).click();
		host.componentInstance.id = 'CR-2';
		host.detectChanges();
		await flush();
		host.detectChanges();

		call.reject(new Error('Network error')); // not applied: the store still has CR-1 pending
		await flush();
		await flush();
		host.detectChanges();

		expect(readSpy).toHaveBeenCalledWith(users.approver, 'CR-1'); // the background re-read
		expect(emitted.filter((cr) => cr.id === 'CR-1')).toEqual([]);
		expect(detail().action).toEqual({ status: 'idle' });
		expect(host.nativeElement.querySelector('.cr-actions__error')).toBeNull();
	});
});

describe('CrDetailComponent presentation', () => {
	const el = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement => fixture.nativeElement;
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

	it('shows the CR id and agreement id above the title, and tints the delta by its direction', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(text(el(fixture).querySelector('.cr-detail__eyebrow'))).toBe('CR-1 · Agreement AGR-1');
		expect(el(fixture).querySelector('.cr-detail__delta')?.getAttribute('data-sign')).toBe('up');
	});

	it('reads each timeline entry as one sentence, even though the date sits on its own line', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const first = el(fixture).querySelector('.cr-timeline__entry');
		expect(text(first)).toBe('Created by alice on 2 Mar 2026, 09:00 UTC');
		expect(first?.querySelector('.cr-timeline__dot')?.getAttribute('aria-hidden')).toBe('true');
	});

	it('labels each diff row with its kind in words (the icon is hidden from screen readers) and summarises the diff', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const badges = Array.from(el(fixture).querySelectorAll('.cr-diff__kind .cr-kind'));
		expect(badges.map((b) => b.getAttribute('data-kind'))).toEqual(['changed', 'unchanged']);
		const label = (b: Element) =>
			text(b)
				.replace(text(b.querySelector('.cr-kind__icon')), '')
				.trim();
		expect(badges.map(label)).toEqual(['Changed', 'Unchanged']);
		expect(badges.every((b) => b.querySelector('.cr-kind__icon')?.getAttribute('aria-hidden') === 'true')).toBe(true);
		expect(text(el(fixture).querySelector('.cr-diff__summary'))).toBe('1 changed, 1 unchanged');
	});

	it('labels every Before and After cell (data-label), which the stacked phone layout shows in place of the column headers', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const labels = (selector: string) => Array.from(el(fixture).querySelectorAll(selector)).map((c) => c.getAttribute('data-label'));
		expect(labels('.cr-diff__before')).toEqual(['Before', 'Before']);
		expect(labels('.cr-diff__after')).toEqual(['After', 'After']);
		expect(labels('.cr-diff__totals td')).toEqual(['Before', 'After', 'Difference']);
	});

	it('draws each kind icon as an SVG, not a font glyph (the pencil character read like a "no entry" sign)', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const icons = Array.from(el(fixture).querySelectorAll('.cr-diff__kind .cr-kind__icon'));
		expect(icons).toHaveLength(2);
		for (const icon of icons) {
			expect(icon.querySelectorAll('svg path')).toHaveLength(1);
			expect(text(icon)).toBe('');
		}
	});

	it('shows a spinner only on the button whose action is in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const pending = deferred<CrDetail>();
		jest.spyOn(api, 'approve').mockReturnValue(pending.promise);
		const approveBtn = el(fixture).querySelector('.cr-actions__approve') as HTMLButtonElement;
		expect(approveBtn.querySelector('.spinner')).toBeNull();

		approveBtn.click();
		fixture.detectChanges();

		expect(approveBtn.querySelector('.spinner')).not.toBeNull();
		expect(approveBtn.classList).toContain('btn--busy');
		expect(el(fixture).querySelector('.cr-actions__reject-btn .spinner')).toBeNull();

		pending.resolve({ ...details['CR-1'], status: 'APPROVED' });
		await flush();
		fixture.detectChanges();
		expect(el(fixture).querySelector('.cr-actions__approve .spinner')).toBeNull();
	});
});

describe('CrDetailComponent keyboard focus after a decision (QA-010)', () => {
	const el = (fixture: ComponentFixture<CrDetailComponent>): HTMLElement => fixture.nativeElement;
	const approveBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__approve') as HTMLButtonElement;
	const rejectBtn = (fixture: ComponentFixture<CrDetailComponent>) =>
		el(fixture).querySelector('.cr-actions__reject-btn') as HTMLButtonElement;
	const notice = (fixture: ComponentFixture<CrDetailComponent>) => el(fixture).querySelector('#cr-actions-success') as HTMLElement;
	const typeReason = (fixture: ComponentFixture<CrDetailComponent>, value: string) => {
		const box = el(fixture).querySelector('.cr-actions__reason') as HTMLTextAreaElement;
		box.value = value;
		box.dispatchEvent(new Event('input'));
		fixture.detectChanges();
	};
	/**
	 * Press a button the way a keyboard user does: focus it, activate it, then render. A real browser
	 * drops focus to <body> when the focused button gets disabled; jsdom does not (and ignores blur() on a
	 * disabled element), so the test re-enables it for a moment to blur it.
	 */
	const press = (fixture: ComponentFixture<CrDetailComponent>, button: HTMLButtonElement) => {
		button.focus();
		button.click();
		fixture.detectChanges();
		if (button.disabled) {
			button.disabled = false;
			button.blur();
			button.disabled = true;
		}
	};
	const settle = async (fixture: ComponentFixture<CrDetailComponent>) => {
		await flush(); // the action call settles
		await flush(); // a re-read after a failure settles
		fixture.detectChanges();
	};

	it('moves focus to the confirmation after Approve, which is focusable only while it has a message', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(notice(fixture).hasAttribute('tabindex')).toBe(false); // empty: not a focus stop

		press(fixture, approveBtn(fixture));
		await settle(fixture);

		expect(notice(fixture).textContent?.trim()).toBe('Change request approved.');
		expect(notice(fixture).getAttribute('tabindex')).toBe('-1');
		expect(document.activeElement).toBe(notice(fixture));
	});

	it('moves focus to the confirmation after Reject, whose form is removed', async () => {
		const fixture = await render(users.approver, 'CR-1');
		typeReason(fixture, 'Too expensive');

		press(fixture, rejectBtn(fixture));
		await settle(fixture);

		expect(el(fixture).querySelector('.cr-actions__reject')).toBeNull();
		expect(notice(fixture).textContent?.trim()).toBe('Change request rejected.');
		expect(document.activeElement).toBe(notice(fixture));
	});

	it('moves focus to the confirmation after a failed approve that turned out to be applied', async () => {
		const fixture = await render(users.approver, 'CR-1');
		TestBed.inject(CrApiService).failNext = true; // the mock applies the approve, then rejects the call

		press(fixture, approveBtn(fixture));
		await settle(fixture);

		expect(notice(fixture).textContent?.trim()).toBe('Your approval went through, even though the response reported an error.');
		expect(document.activeElement).toBe(notice(fixture));
	});

	it('returns focus to Approve after an approve that really failed, so a retry is one key away', async () => {
		const fixture = await render(users.approver, 'CR-1');
		jest.spyOn(TestBed.inject(CrApiService), 'approve').mockImplementation(failLater); // store untouched

		press(fixture, approveBtn(fixture));
		expect(document.activeElement).toBe(document.body); // lost while the call and the re-read run
		await settle(fixture);

		expect(el(fixture).querySelector('.cr-actions__error')).not.toBeNull();
		expect(approveBtn(fixture).disabled).toBe(false);
		expect(document.activeElement).toBe(approveBtn(fixture));
	});

	it('returns focus to Reject after a reject that really failed, with the reason kept', async () => {
		const fixture = await render(users.approver, 'CR-1');
		jest.spyOn(TestBed.inject(CrApiService), 'reject').mockImplementation(failLater);
		typeReason(fixture, 'Too expensive');

		press(fixture, rejectBtn(fixture));
		await settle(fixture);

		expect(fixture.componentInstance.rejectControl.value).toBe('Too expensive');
		expect(document.activeElement).toBe(rejectBtn(fixture));
	});

	it('moves focus to Reload when the outcome cannot be confirmed', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		jest.spyOn(api, 'approve').mockImplementation(failLater);
		jest.spyOn(api, 'getChangeRequest').mockImplementationOnce(failLater);

		press(fixture, approveBtn(fixture));
		await settle(fixture);

		expect(document.activeElement).toBe(el(fixture).querySelector('.cr-actions__reload'));
	});

	it('moves focus to the confirmation after a double-click left focus on the detail pane itself (QA-011)', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const pane = el(fixture).querySelector('section.cr-detail') as HTMLElement;

		press(fixture, approveBtn(fixture));
		pane.focus(); // where Chrome puts focus when the second click hits the disabled button
		await settle(fixture);

		expect(document.activeElement).toBe(notice(fixture));
	});

	it('leaves focus on another control in the pane if the user moved there while the call was in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const diffScroll = el(fixture).querySelector('.cr-diff__scroll') as HTMLElement;

		press(fixture, approveBtn(fixture));
		diffScroll.focus();
		await settle(fixture);

		expect(document.activeElement).toBe(diffScroll);
	});

	it('leaves focus alone if the user moved it elsewhere while the call was in flight', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const outside = document.createElement('button');
		document.body.appendChild(outside);
		try {
			press(fixture, approveBtn(fixture));
			outside.focus();
			await settle(fixture);

			expect(notice(fixture).textContent?.trim()).toBe('Change request approved.');
			expect(document.activeElement).toBe(outside);
		} finally {
			outside.remove();
		}
	});
});

describe('CrDetailComponent diff order and collapsed unchanged lines', () => {
	const el = (fixture: ComponentFixture<unknown>): HTMLElement => fixture.nativeElement;
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
	const toggle = (fixture: ComponentFixture<unknown>) => el(fixture).querySelector('.cr-diff__toggle') as HTMLButtonElement | null;
	const unchangedBody = (fixture: ComponentFixture<unknown>) => el(fixture).querySelector('#cr-diff-unchanged') as HTMLElement;
	/** SKUs of the rows a user can see: rows inside a hidden tbody are not shown (nor in the accessibility tree). */
	const shownSkus = (fixture: ComponentFixture<unknown>): string[] =>
		Array.from(el(fixture).querySelectorAll('.cr-diff__row'))
			.filter((row) => !row.closest('tbody')?.hidden)
			.map((row) => text(row.querySelector('.cr-diff__sku')));

	it('collapses the unchanged line of CR-1 behind a "Show 1 unchanged" toggle', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(shownSkus(fixture)).toEqual(['SKU-A']);
		expect(unchangedBody(fixture).hidden).toBe(true);
		const button = toggle(fixture);
		expect(text(button)).toBe('Show 1 unchanged');
		expect(button?.type).toBe('button');
		expect(button?.getAttribute('aria-expanded')).toBe('false');
		expect(button?.getAttribute('aria-controls')).toBe(unchangedBody(fixture).id);
		expect(text(el(fixture).querySelector('.cr-diff__summary'))).toBe('1 changed, 1 unchanged');
	});

	it('shows and hides the unchanged lines with the toggle', async () => {
		const fixture = await render(users.approver, 'CR-1');
		toggle(fixture)?.click();
		fixture.detectChanges();
		expect(shownSkus(fixture)).toEqual(['SKU-A', 'SKU-B']);
		expect(text(toggle(fixture))).toBe('Hide unchanged');
		expect(toggle(fixture)?.getAttribute('aria-expanded')).toBe('true');

		toggle(fixture)?.click();
		fixture.detectChanges();
		expect(shownSkus(fixture)).toEqual(['SKU-A']);
		expect(text(toggle(fixture))).toBe('Show 1 unchanged');
	});

	it('shows every row and no toggle when nothing changed (CR-3)', async () => {
		const fixture = await render(users.approver, 'CR-3');
		expect(shownSkus(fixture)).toEqual(['SKU-C']);
		expect(toggle(fixture)).toBeNull();
	});

	it('shows no toggle when every line changed (CR-2)', async () => {
		const fixture = await render(users.approver, 'CR-2');
		expect(shownSkus(fixture)).toEqual(['SKU-B']);
		expect(toggle(fixture)).toBeNull();
	});

	it('lists changed, added and removed lines before unchanged ones, keeping their own order', async () => {
		TestBed.configureTestingModule({
			imports: [CrDetailComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const item = (sku: string, quantity = 1) => ({ sku, description: sku, quantity, unitPrice: 10 });
		const cr: CrDetail = {
			...details['CR-1'],
			baselineLineItems: [item('U1'), item('C1'), item('U2'), item('R1')],
			proposedLineItems: [item('U1'), item('C1', 2), item('U2'), item('A1')],
		};
		jest.spyOn(TestBed.inject(CrApiService), 'getChangeRequest').mockResolvedValue(cr);
		const fixture = TestBed.createComponent(CrDetailComponent);
		fixture.componentInstance.id = 'CR-1';
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		expect(shownSkus(fixture)).toEqual(['C1', 'R1', 'A1']);
		expect(text(toggle(fixture))).toBe('Show 2 unchanged');
		toggle(fixture)?.click();
		fixture.detectChanges();
		expect(shownSkus(fixture)).toEqual(['C1', 'R1', 'A1', 'U1', 'U2']);
	});

	it('collapses the unchanged lines again when another CR is opened', async () => {
		TestBed.configureTestingModule({
			imports: [HostComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const host = TestBed.createComponent(HostComponent);
		host.detectChanges();
		await flush();
		host.detectChanges();
		toggle(host)?.click();
		host.detectChanges();
		expect(shownSkus(host)).toEqual(['SKU-A', 'SKU-B']);

		host.componentInstance.id = 'CR-3';
		host.detectChanges();
		await flush();
		host.detectChanges();
		host.componentInstance.id = 'CR-1';
		host.detectChanges();
		await flush();
		host.detectChanges();
		expect(shownSkus(host)).toEqual(['SKU-A']);
		expect(toggle(host)?.getAttribute('aria-expanded')).toBe('false');
	});
});

describe('CrDetailComponent server totals check', () => {
	const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

	it('shows no warning when the totals agree (CR-1)', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__totals-warning')).toBeNull();
	});

	it('shows a warning callout next to the totals when the server totals disagree with the line items', async () => {
		TestBed.configureTestingModule({
			imports: [CrDetailComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		const mismatched: CrDetail = { ...details['CR-1'], baselineTotal: 7000, newTotal: 9000 };
		jest.spyOn(TestBed.inject(CrApiService), 'getChangeRequest').mockResolvedValue(mismatched);
		const fixture = TestBed.createComponent(CrDetailComponent);
		fixture.componentInstance.id = 'CR-1';
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		const el: HTMLElement = fixture.nativeElement;
		const warning = el.querySelector('.cr-detail__header .cr-detail__totals-warning');
		expect(warning?.getAttribute('data-tone')).toBe('warning');
		expect(text(warning)).toBe(
			"The totals from the server (before USD 7,000.00, after USD 9,000.00) don't match the line items " +
				'(before USD 8,000.00, after USD 8,500.00). The figures shown are calculated from the line items.',
		);
		expect(text(el.querySelector('.cr-detail__totals'))).toBe('USD 8,000.00 → USD 8,500.00 (Δ +USD 500.00)');
	});
});
