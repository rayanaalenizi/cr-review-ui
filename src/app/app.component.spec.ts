import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { CrApiService } from '../api/cr-api.service';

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

	it('keeps the status filter applied: an approved CR leaves the Pending approval view', async () => {
		const fixture = await renderShell();
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(listRow(fixture, 'CR-1')).toBeDefined();

		await approve(fixture);

		expect((el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement).value).toBe('PENDING_APPROVAL');
		expect(listRow(fixture, 'CR-1')).toBeUndefined();
		expect(el(fixture).querySelector('.cr-list__filtered-empty')?.textContent).toContain('Pending approval');

		chooseStatus(fixture, 'APPROVED');
		expect(listRow(fixture, 'CR-1')).toBeDefined();
	});

	it('also updates the row when the approve call failed but the re-read shows it was applied', async () => {
		const fixture = await renderShell();
		TestBed.inject(CrApiService).failNext = true;

		await approve(fixture);
		await settle(fixture); // the reconcile re-read

		expect(listRow(fixture, 'CR-1')?.querySelector('.cr-status')?.textContent?.trim()).toBe('Approved');
	});
});
