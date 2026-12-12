import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { CrApiService } from '../api/cr-api.service';
import { users } from '../api/fixtures';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function settle(fixture: ComponentFixture<AppComponent>): Promise<void> {
	fixture.detectChanges();
	await flush(); // the shell's reload timer and the mock API both resolve on a 0 ms timer
	fixture.detectChanges();
	await flush();
	fixture.detectChanges();
}

async function renderShell(): Promise<ComponentFixture<AppComponent>> {
	TestBed.configureTestingModule({ imports: [AppComponent] });
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(AppComponent);
	await settle(fixture);
	return fixture;
}

describe('AppComponent user switch', () => {
	const el = (fixture: ComponentFixture<AppComponent>): HTMLElement => fixture.nativeElement;
	const actAs = async (fixture: ComponentFixture<AppComponent>, key: string): Promise<void> => {
		const select = el(fixture).querySelector('.app-header select') as HTMLSelectElement;
		select.value = key;
		select.dispatchEvent(new Event('change'));
		await settle(fixture);
	};
	const rowIds = (fixture: ComponentFixture<AppComponent>): string[] =>
		Array.from(el(fixture).querySelectorAll('.cr-list__row')).map((row) => (row.querySelector('td')?.textContent ?? '').trim());

	it('opens CR-1 for the default approver', async () => {
		const fixture = await renderShell();
		expect(el(fixture).querySelector('.cr-detail__header h2')?.textContent).toContain('Add 1 unit of SKU-A');
	});

	it('names each "Acting as" option by user, role and org, with the current user selected', async () => {
		const fixture = await renderShell();
		const select = el(fixture).querySelector('.app-header select') as HTMLSelectElement;
		expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
			'mona · approver · org-alpha',
			'val · viewer · org-alpha',
			'bob · otherOrg · org-beta',
		]);
		expect(select.value).toBe('approver');
	});

	it('clears the selection on a user switch instead of loading a CR from the previous org', async () => {
		const fixture = await renderShell();
		const getSpy = jest.spyOn(TestBed.inject(CrApiService), 'getChangeRequest');

		await actAs(fixture, 'otherOrg');

		expect(rowIds(fixture)).toEqual(['CR-9']);
		expect(el(fixture).querySelector('.cr-detail__error')).toBeNull();
		expect(el(fixture).querySelector('app-cr-detail')).toBeNull();
		expect(el(fixture).querySelector('.app-no-selection')?.textContent).toContain('Select a change request');
		expect(el(fixture).querySelector('.cr-list__row--selected')).toBeNull();
		expect(getSpy).not.toHaveBeenCalled(); // no request for a CR the new user never picked
	});

	it('loads the row the new user picks, and clears it again when switching back', async () => {
		const fixture = await renderShell();
		await actAs(fixture, 'otherOrg');

		(el(fixture).querySelector('.cr-list__open') as HTMLButtonElement).click();
		await settle(fixture);
		expect(el(fixture).querySelector('.cr-detail__header h2')?.textContent).toContain('Beta org change');

		await actAs(fixture, 'approver');
		expect(rowIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
		expect(el(fixture).querySelector('.cr-detail__error')).toBeNull();
		expect(el(fixture).querySelector('.app-no-selection')).not.toBeNull();
	});
});

describe('AppComponent list refresh after an action', () => {
	const el = (fixture: ComponentFixture<AppComponent>): HTMLElement => fixture.nativeElement;
	const listRow = (fixture: ComponentFixture<AppComponent>, id: string): HTMLTableRowElement | undefined =>
		Array.from(el(fixture).querySelectorAll('.cr-list__row') as NodeListOf<HTMLTableRowElement>).find(
			(row) => (row.querySelector('td')?.textContent ?? '').trim() === id,
		);
	const approve = async (fixture: ComponentFixture<AppComponent>): Promise<void> => {
		(el(fixture).querySelector('.cr-actions__approve') as HTMLButtonElement).click();
		await settle(fixture);
	};
	const chooseStatus = (fixture: ComponentFixture<AppComponent>, status: string): void => {
		const select = el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement;
		select.value = status;
		select.dispatchEvent(new Event('change'));
		fixture.detectChanges();
	};

	it('shows the new status in the list row after Approve, keeping the selection and without reloading the list', async () => {
		const fixture = await renderShell();
		const listSpy = jest.spyOn(TestBed.inject(CrApiService), 'listChangeRequests');
		expect(listRow(fixture, 'CR-1')?.querySelector('.cr-status')?.textContent?.trim()).toBe('Pending approval');

		await approve(fixture);

		const row = listRow(fixture, 'CR-1');
		expect(row?.querySelector('.cr-status')?.textContent?.trim()).toBe('Approved');
		expect(row?.classList).toContain('cr-list__row--selected');
		expect(listSpy).not.toHaveBeenCalled();
	});

	it('keeps the status filter applied, but keeps the approved, selected CR listed with a note', async () => {
		const fixture = await renderShell();
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(listRow(fixture, 'CR-1')).toBeDefined();

		await approve(fixture);

		expect((el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement).value).toBe('PENDING_APPROVAL');
		const row = listRow(fixture, 'CR-1');
		expect(row?.classList).toContain('cr-list__row--selected');
		expect(row?.querySelector('.cr-list__off-filter')?.textContent?.trim()).toBe("Doesn't match the filter");
		expect(el(fixture).querySelector('.cr-list__filtered-empty')).toBeNull(); // QA-021: a compact note instead
		expect(el(fixture).querySelector('.cr-list__kept-note')?.textContent).toContain('No other change requests are “Pending approval”.');

		chooseStatus(fixture, 'APPROVED');
		expect(listRow(fixture, 'CR-1')?.querySelector('.cr-list__off-filter')).toBeNull();
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(listRow(fixture, 'CR-1')).toBeUndefined(); // a newly chosen filter applies normally
	});

	it('also updates the row when the approve call failed but the re-read shows it was applied', async () => {
		const fixture = await renderShell();
		TestBed.inject(CrApiService).failNext = true;

		await approve(fixture);
		await settle(fixture); // the reconcile re-read

		expect(listRow(fixture, 'CR-1')?.querySelector('.cr-status')?.textContent?.trim()).toBe('Approved');
	});

	describe('when the user opens another CR while the approve is in flight (QA-006)', () => {
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const LATENCY = 20;
		const status = (fixture: ComponentFixture<AppComponent>, id: string) =>
			listRow(fixture, id)?.querySelector('.cr-status')?.textContent?.trim();
		const approveThenOpenCr2 = async (fixture: ComponentFixture<AppComponent>): Promise<void> => {
			(el(fixture).querySelector('.cr-actions__approve') as HTMLButtonElement).click();
			fixture.detectChanges();
			(el(fixture).querySelectorAll('.cr-list__open')[1] as HTMLButtonElement).click(); // CR-2, before the approve returns
			fixture.detectChanges();
			await wait(LATENCY * 6); // the approve, a re-read if it failed, and the CR-2 load all finish
			await settle(fixture);
		};
		const expectCr2WithoutMessages = (fixture: ComponentFixture<AppComponent>): void => {
			expect(el(fixture).querySelector('.cr-detail__header h2')?.textContent).toContain('Replace SKU-B supplier');
			expect(el(fixture).querySelector('.cr-actions__success')?.textContent?.trim()).toBe('');
			expect(el(fixture).querySelector('.cr-actions__error')).toBeNull();
			expect(el(fixture).querySelector('.cr-actions__unconfirmed')).toBeNull();
		};
		const approvals = async (): Promise<number> => {
			const api = TestBed.inject(CrApiService);
			const latency = api.latencyMs;
			api.latencyMs = 0;
			const cr = await api.getChangeRequest(users.approver, 'CR-1');
			api.latencyMs = latency;
			return cr.audit.filter((a) => a.action === 'APPROVE').length;
		};

		it('the CR-1 row ends Approved, while the detail shows CR-2 with no action messages', async () => {
			const fixture = await renderShell();
			TestBed.inject(CrApiService).latencyMs = LATENCY;

			await approveThenOpenCr2(fixture);

			expect(status(fixture, 'CR-1')).toBe('Approved');
			expectCr2WithoutMessages(fixture);
			expect(await approvals()).toBe(1);
		});

		it('a failed approve that was applied anyway still ends Approved in the list (background re-read)', async () => {
			const fixture = await renderShell();
			const api = TestBed.inject(CrApiService);
			api.latencyMs = LATENCY;
			api.failNext = true; // consumed by the approve, which the mock has already written to its store

			await approveThenOpenCr2(fixture);

			expect(api.failNext).toBe(false);
			expect(status(fixture, 'CR-1')).toBe('Approved');
			expectCr2WithoutMessages(fixture);
			expect(await approvals()).toBe(1);
		});

		it('if the background re-read fails too, opening CR-1 again corrects the row (load emits)', async () => {
			const fixture = await renderShell();
			const api = TestBed.inject(CrApiService);
			api.latencyMs = LATENCY;
			api.failNext = true;
			const realRead = api.getChangeRequest.bind(api);
			let rereadFailed = false;
			jest.spyOn(api, 'getChangeRequest').mockImplementation((user, id) => {
				if (id === 'CR-1' && !rereadFailed) {
					rereadFailed = true;
					// Fail from a timer, like the mock API does: an already-rejected promise is reported by
					// zone.js as unhandled before the component's `await` attaches its handler (QA-012).
					return new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Network error')), 0));
				}
				return realRead(user, id);
			});

			await approveThenOpenCr2(fixture);
			expect(status(fixture, 'CR-1')).toBe('Pending approval'); // outcome unknown: nothing to tell the list yet

			(el(fixture).querySelectorAll('.cr-list__open')[0] as HTMLButtonElement).click(); // reopen CR-1
			fixture.detectChanges();
			await wait(LATENCY * 3);
			await settle(fixture);

			expect(el(fixture).querySelector('.cr-detail .cr-status')?.textContent?.trim()).toBe('Approved');
			expect(status(fixture, 'CR-1')).toBe('Approved');
			expect(await approvals()).toBe(1);
		});
	});

	it('a load that brings a newer copy of the CR updates its row (someone else changed it)', async () => {
		const fixture = await renderShell();
		const api = TestBed.inject(CrApiService);
		await api.approve(users.approver, 'CR-1', '2030-01-01T00:00:00.000Z'); // a change the list never heard of
		expect(listRow(fixture, 'CR-1')?.querySelector('.cr-status')?.textContent?.trim()).toBe('Pending approval');

		(el(fixture).querySelectorAll('.cr-list__open')[1] as HTMLButtonElement).click();
		await settle(fixture);
		(el(fixture).querySelectorAll('.cr-list__open')[0] as HTMLButtonElement).click();
		await settle(fixture);

		expect(listRow(fixture, 'CR-1')?.querySelector('.cr-status')?.textContent?.trim()).toBe('Approved');
	});
});

describe('AppComponent demo controls', () => {
	const el = (fixture: ComponentFixture<AppComponent>): HTMLElement => fixture.nativeElement;
	const latencySelect = (fixture: ComponentFixture<AppComponent>): HTMLSelectElement =>
		el(fixture).querySelector('.app-demo__latency') as HTMLSelectElement;
	const failNextBox = (fixture: ComponentFixture<AppComponent>): HTMLInputElement =>
		el(fixture).querySelector('.app-demo__fail-next') as HTMLInputElement;

	it('is labelled as demo-only and lives in the header, not inside the reviewer components', async () => {
		const fixture = await renderShell();
		expect(el(fixture).querySelector('.app-header .app-demo legend')?.textContent).toContain('Demo only');
		expect(el(fixture).querySelector('app-cr-list .app-demo, app-cr-detail .app-demo')).toBeNull();
	});

	it('offers None, 1.5 s and 3 s latency, starts at None, and sets the mock API latency', async () => {
		const fixture = await renderShell();
		const api = TestBed.inject(CrApiService);
		const select = latencySelect(fixture);
		expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual(['None', '1.5 s', '3 s']);
		expect(select.value).toBe('0');

		select.value = '3000';
		select.dispatchEvent(new Event('change'));
		fixture.detectChanges();
		expect(api.latencyMs).toBe(3000);
		expect(latencySelect(fixture).value).toBe('3000');

		select.value = '0';
		select.dispatchEvent(new Event('change'));
		expect(api.latencyMs).toBe(0);
	});

	it('Fail next request makes the next call fail, then unticks itself once the API consumed it', async () => {
		const fixture = await renderShell();
		const api = TestBed.inject(CrApiService);
		const box = failNextBox(fixture);
		expect(box.checked).toBe(false);

		box.checked = true;
		box.dispatchEvent(new Event('change'));
		fixture.detectChanges();
		expect(api.failNext).toBe(true);
		expect(failNextBox(fixture).checked).toBe(true);

		(el(fixture).querySelectorAll('.cr-list__open')[1] as HTMLButtonElement).click(); // open CR-2: this load fails
		await settle(fixture);

		expect(el(fixture).querySelector('.cr-detail__error')?.textContent).toContain('Network error');
		expect(api.failNext).toBe(false);
		expect(failNextBox(fixture).checked).toBe(false);
	});

	it('unticking Fail next request before any call clears it', async () => {
		const fixture = await renderShell();
		const box = failNextBox(fixture);
		box.checked = true;
		box.dispatchEvent(new Event('change'));
		box.checked = false;
		box.dispatchEvent(new Event('change'));
		fixture.detectChanges();
		expect(TestBed.inject(CrApiService).failNext).toBe(false);
	});
});
