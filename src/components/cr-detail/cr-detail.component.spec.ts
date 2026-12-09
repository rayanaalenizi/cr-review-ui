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
		detail().actionError = 'Network error';
		host.componentInstance.id = 'CR-2';
		host.detectChanges();

		expect(detail().rejectControl.value).toBe('');
		expect(detail().actionError).toBeUndefined();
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

		const skuB = diffRows(fixture)[1];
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
