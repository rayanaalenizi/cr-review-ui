import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
	countByFilter,
	CrListComponent,
	filterByStatus,
	filterKeeping,
	filterOptions,
	matchesFilter,
	mergeUpdate,
	StatusFilter,
} from './cr-list.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { details, summaries, users } from '../../api/fixtures';
import { CrSummary, ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function render(user: ReqUser): Promise<ComponentFixture<CrListComponent>> {
	TestBed.configureTestingModule({
		imports: [CrListComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrListComponent);
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded/empty state
	return fixture;
}

describe('CrListComponent', () => {
	it('renders a row per change request in the user org', async () => {
		const fixture = await render(users.approver);
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3); // org-alpha: CR-1, CR-2, CR-3
	});

	it('shows the empty state when the org has no change requests', async () => {
		const fixture = await render({ id: 'x', orgCode: 'org-empty', policies: ['cr_r_o'] });
		expect(fixture.nativeElement.querySelector('.cr-list__empty')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
	});

	it('offers Check again in the empty state, which reloads the list', async () => {
		const fixture = await render({ id: 'x', orgCode: 'org-empty', policies: ['cr_r_o'] });
		const listSpy = jest.spyOn(TestBed.inject(CrApiService), 'listChangeRequests');
		(fixture.nativeElement.querySelector('.cr-list__refresh') as HTMLButtonElement).click();
		fixture.detectChanges();
		expect(listSpy).toHaveBeenCalledTimes(1);
		expect(fixture.nativeElement.querySelector('.cr-list__loading')).not.toBeNull();
	});
});

describe('filterByStatus', () => {
	const rows = summaries.filter((s) => s.orgCode === 'org-alpha');

	it('keeps every row for ALL, as a copy', () => {
		const result = filterByStatus(rows, 'ALL');
		expect(result.map((r) => r.id)).toEqual(['CR-1', 'CR-2', 'CR-3']);
		expect(result).not.toBe(rows);
	});

	it('keeps only rows with the selected status', () => {
		expect(filterByStatus(rows, 'APPLIED').map((r) => r.id)).toEqual(['CR-2']);
	});

	it('returns no rows when nothing matches', () => {
		expect(filterByStatus(rows, 'REJECTED')).toEqual([]);
	});
});

describe('filterKeeping', () => {
	const rows = summaries.filter((s) => s.orgCode === 'org-alpha');

	it('keeps the given row even when its status does not match, in list order', () => {
		expect(filterKeeping(rows, 'DRAFT', 'CR-1').map((r) => r.id)).toEqual(['CR-1', 'CR-3']);
	});

	it('behaves like filterByStatus when there is no row to keep, or it already matches', () => {
		expect(filterKeeping(rows, 'DRAFT', null).map((r) => r.id)).toEqual(['CR-3']);
		expect(filterKeeping(rows, 'DRAFT', 'CR-3').map((r) => r.id)).toEqual(['CR-3']);
		expect(filterKeeping(rows, 'ALL', 'CR-2').map((r) => r.id)).toEqual(['CR-1', 'CR-2', 'CR-3']);
	});

	it('ignores an id that is not in the rows', () => {
		expect(filterKeeping(rows, 'REJECTED', 'CR-404')).toEqual([]);
	});
});

describe('matchesFilter', () => {
	it('matches every row for ALL and only the same status otherwise', () => {
		expect(matchesFilter(summaries[0], 'ALL')).toBe(true);
		expect(matchesFilter(summaries[0], 'PENDING_APPROVAL')).toBe(true);
		expect(matchesFilter(summaries[0], 'APPROVED')).toBe(false);
	});
});

describe('CrListComponent keeps the selected row visible when its status leaves the filter', () => {
	const el = (fixture: ComponentFixture<CrListComponent>): HTMLElement => fixture.nativeElement;
	const renderedIds = (fixture: ComponentFixture<CrListComponent>): string[] =>
		Array.from(el(fixture).querySelectorAll('.cr-list__row')).map((row) => (row.querySelector('td')?.textContent ?? '').trim());
	const chooseStatus = (fixture: ComponentFixture<CrListComponent>, status: string): void => {
		const select = el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement;
		select.value = status;
		select.dispatchEvent(new Event('change'));
		fixture.detectChanges();
	};
	const approvedCr1 = { ...details['CR-1'], status: 'APPROVED' as const, updatedAt: '2026-04-01T00:00:00.000Z' };

	/** Filtered to Pending approval with CR-1 selected, then CR-1 is approved. */
	async function approveWhileFiltered(): Promise<ComponentFixture<CrListComponent>> {
		const fixture = await render(users.approver);
		fixture.componentInstance.selectedId = 'CR-1';
		chooseStatus(fixture, 'PENDING_APPROVAL');
		fixture.componentInstance.applyUpdate(approvedCr1);
		fixture.detectChanges();
		return fixture;
	}

	it('keeps the approved CR-1 listed, selected, with a "Doesn\'t match the filter" note tied to its button', async () => {
		const fixture = await approveWhileFiltered();
		expect(renderedIds(fixture)).toEqual(['CR-1']);
		const row = el(fixture).querySelector('.cr-list__row') as HTMLElement;
		expect(row.classList).toContain('cr-list__row--selected');
		expect(row.querySelector('.cr-status')?.textContent?.trim()).toBe('Approved');
		const note = row.querySelector('.cr-list__off-filter');
		expect(note?.textContent?.trim()).toBe("Doesn't match the filter");
		expect(row.querySelector('.cr-list__open')?.getAttribute('aria-describedby')).toBe(note?.id);
	});

	it('says nothing else matches in a one-line note under the kept row, not the full empty state (QA-021)', async () => {
		const fixture = await approveWhileFiltered();
		expect(el(fixture).querySelector('.cr-list__filtered-empty')).toBeNull();
		const note = el(fixture).querySelector('.cr-list__kept-note') as HTMLElement;
		expect(note.textContent?.replace(/\s+/g, ' ').trim()).toBe(
			"No other change requests are “Pending approval”. CR-1 stays listed while it's open. Clear filter",
		);
		// Below the table, and not a live region, so it does not talk over the detail's "Change request approved."
		expect(el(fixture).querySelector('.cr-list__table + .cr-list__kept-note')).toBe(note);
		expect(note.getAttribute('role')).toBeNull();
		expect(note.getAttribute('aria-live')).toBeNull();
	});

	it('Clear filter in the note shows every row and moves focus to the status select', async () => {
		const fixture = await approveWhileFiltered();
		const clear = el(fixture).querySelector('.cr-list__kept-note button') as HTMLButtonElement;
		expect(clear.type).toBe('button');
		expect(clear.textContent?.trim()).toBe('Clear filter');
		clear.focus();
		clear.click();
		fixture.detectChanges();
		expect(renderedIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
		expect(el(fixture).querySelector('.cr-list__kept-note')).toBeNull();
		expect(document.activeElement).toBe(el(fixture).querySelector('.cr-list__filter'));
	});

	it('goes back to the full filtered-empty state once the kept row is gone', async () => {
		const fixture = await approveWhileFiltered();
		fixture.componentInstance.selectedId = null;
		fixture.detectChanges();
		expect(el(fixture).querySelector('.cr-list__kept-note')).toBeNull();
		expect(el(fixture).querySelector('.cr-list__filtered-empty')?.getAttribute('role')).toBe('status');
	});

	it('shows no note on rows that match the filter', async () => {
		const fixture = await render(users.approver);
		fixture.componentInstance.selectedId = 'CR-1';
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(el(fixture).querySelector('.cr-list__off-filter')).toBeNull();
		expect(el(fixture).querySelector('.cr-list__open')?.getAttribute('aria-describedby')).toBeNull();
	});

	it('drops the kept row once the selection is cleared', async () => {
		const fixture = await approveWhileFiltered();
		fixture.componentInstance.selectedId = null;
		fixture.detectChanges();
		expect(renderedIds(fixture)).toEqual([]);
		expect(el(fixture).querySelector('.cr-list__table')).toBeNull();
	});

	it('applies a newly chosen filter normally, the selected row included', async () => {
		const fixture = await approveWhileFiltered();
		chooseStatus(fixture, 'DRAFT');
		expect(renderedIds(fixture)).toEqual(['CR-3']);
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(renderedIds(fixture)).toEqual([]);
	});

	it('does not bring back a selected row that the filter already hid', async () => {
		const fixture = await render(users.approver);
		fixture.componentInstance.selectedId = 'CR-1';
		chooseStatus(fixture, 'DRAFT'); // CR-1 hidden while still selected
		fixture.componentInstance.applyUpdate(approvedCr1);
		fixture.detectChanges();
		expect(renderedIds(fixture)).toEqual(['CR-3']);
	});

	it('keeps other rows that leave the filter hidden', async () => {
		const fixture = await render(users.approver);
		fixture.componentInstance.selectedId = 'CR-3';
		chooseStatus(fixture, 'PENDING_APPROVAL');
		fixture.componentInstance.applyUpdate(approvedCr1); // CR-1 is not the selected row
		fixture.detectChanges();
		expect(renderedIds(fixture)).toEqual([]);
	});
});

describe('CrListComponent status filter', () => {
	const el = (fixture: ComponentFixture<CrListComponent>): HTMLElement => fixture.nativeElement;
	const renderedIds = (fixture: ComponentFixture<CrListComponent>): string[] =>
		Array.from(el(fixture).querySelectorAll('.cr-list__row')).map((row) => (row.querySelector('td')?.textContent ?? '').trim());
	const chooseStatus = (fixture: ComponentFixture<CrListComponent>, status: string): void => {
		const select: HTMLSelectElement = el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement;
		select.value = status;
		select.dispatchEvent(new Event('change'));
		fixture.detectChanges();
	};
	const selectedOption = (fixture: ComponentFixture<CrListComponent>): string =>
		(el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement).value;

	it('shows ALL selected by default', async () => {
		const fixture = await render(users.approver);
		expect(selectedOption(fixture)).toBe('ALL');
	});

	it('narrows visibleRows and the rendered rows when a status is chosen', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(fixture.componentInstance.visibleRows.map((r) => r.id)).toEqual(['CR-1']);
		expect(renderedIds(fixture)).toEqual(['CR-1']);
		expect(selectedOption(fixture)).toBe('PENDING_APPROVAL');
	});

	it('restores every row when ALL is chosen again', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'DRAFT');
		expect(renderedIds(fixture)).toEqual(['CR-3']);
		chooseStatus(fixture, 'ALL');
		expect(renderedIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
	});

	it('shows a filtered-empty message naming the status and hides the table when nothing matches', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'REJECTED');
		const message = el(fixture).querySelector('.cr-list__filtered-empty');
		expect(message?.textContent).toContain('“Rejected”');
		expect(message?.getAttribute('role')).toBe('status');
		expect(el(fixture).querySelector('.cr-list__table')).toBeNull();
		expect(el(fixture).querySelector('.cr-list__empty')).toBeNull(); // not the "org has no CRs" state
		expect(el(fixture).querySelector('.cr-list__kept-note')).toBeNull(); // no kept row, so no compact note
	});

	it('Clear filter resets to ALL, shows every row again and resyncs the select', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'REJECTED');
		(el(fixture).querySelector('.cr-list__clear-filter') as HTMLButtonElement).click();
		fixture.detectChanges();
		expect(fixture.componentInstance.statusFilter).toBe('ALL');
		expect(el(fixture).querySelector('.cr-list__filtered-empty')).toBeNull();
		expect(renderedIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
		expect(selectedOption(fixture)).toBe('ALL');
	});

	it('moves focus to the status select after Clear filter, instead of dropping it to the page', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'REJECTED');
		const clear = el(fixture).querySelector('.cr-list__clear-filter') as HTMLButtonElement;
		clear.focus();
		clear.click();
		fixture.detectChanges();
		expect(el(fixture).querySelector('.cr-list__clear-filter')).toBeNull();
		expect(document.activeElement).toBe(el(fixture).querySelector('.cr-list__filter'));
	});
});

describe('CrListComponent loading and error states', () => {
	afterEach(() => {
		jest.useRealTimers();
	});

	it('shows the loading state while the API is pending, then the rows', async () => {
		TestBed.configureTestingModule({
			imports: [CrListComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		TestBed.inject(CrApiService).latencyMs = 1000;
		jest.useFakeTimers();
		const fixture = TestBed.createComponent(CrListComponent);
		fixture.detectChanges(); // ngOnInit -> load() starts

		const el: HTMLElement = fixture.nativeElement;
		expect(el.querySelector('.cr-list__loading')?.textContent?.trim()).toBe('Loading change requests…');
		expect(el.querySelector('.cr-list__loading')?.getAttribute('role')).toBe('status');
		// Skeleton rows are decoration: hidden from assistive tech, which hears the status text instead.
		expect(el.querySelectorAll('.cr-list__skeleton-row').length).toBe(4);
		expect(el.querySelector('.cr-list__skeleton')?.getAttribute('aria-hidden')).toBe('true');
		expect(el.querySelector('.cr-list')?.getAttribute('aria-busy')).toBe('true');
		expect(el.querySelector('.cr-list__table')).toBeNull();

		await jest.advanceTimersByTimeAsync(999);
		fixture.detectChanges();
		expect(el.querySelector('.cr-list__loading')).not.toBeNull(); // still pending just before the latency elapses

		await jest.advanceTimersByTimeAsync(1);
		fixture.detectChanges();
		expect(el.querySelector('.cr-list__loading')).toBeNull();
		expect(el.querySelector('.cr-list__skeleton')).toBeNull();
		expect(el.querySelectorAll('.cr-list__row').length).toBe(3);
		expect(el.querySelector('.cr-list')?.getAttribute('aria-busy')).toBe('false');
	});

	it('shows the error state with Retry, and Retry recovers', async () => {
		TestBed.configureTestingModule({
			imports: [CrListComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		TestBed.inject(CrApiService).failNext = true;
		const fixture = TestBed.createComponent(CrListComponent);
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		const el: HTMLElement = fixture.nativeElement;
		const error = el.querySelector('.cr-list__error');
		expect(error?.textContent).toContain('Network error');
		expect(el.querySelector('.cr-list__table')).toBeNull();

		(error?.querySelector('button') as HTMLButtonElement).click(); // Retry (failNext reset itself)
		fixture.detectChanges();
		expect(el.querySelector('.cr-list__loading')).not.toBeNull();
		await flush();
		fixture.detectChanges();
		expect(el.querySelector('.cr-list__error')).toBeNull();
		expect(el.querySelectorAll('.cr-list__row').length).toBe(3);
	});

	it('keeps keyboard focus on the list heading while Retry reloads and after it succeeds', async () => {
		TestBed.configureTestingModule({
			imports: [CrListComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		TestBed.inject(CrApiService).failNext = true;
		const fixture = TestBed.createComponent(CrListComponent);
		fixture.detectChanges();
		await flush();
		fixture.detectChanges();

		const el: HTMLElement = fixture.nativeElement;
		const heading = el.querySelector('.cr-list__heading');
		const retry = el.querySelector('.cr-list__retry') as HTMLButtonElement;
		retry.focus();
		retry.click();
		fixture.detectChanges();
		expect(el.querySelector('.cr-list__retry')).toBeNull();
		expect(document.activeElement).toBe(heading); // during loading

		await flush();
		fixture.detectChanges();
		expect(el.querySelectorAll('.cr-list__row').length).toBe(3);
		expect(document.activeElement).toBe(heading); // once loaded
	});
});

describe('CrListComponent row presentation and selection', () => {
	const rowFor = (fixture: ComponentFixture<CrListComponent>, id: string): HTMLTableRowElement =>
		Array.from(fixture.nativeElement.querySelectorAll('.cr-list__row') as NodeListOf<HTMLTableRowElement>).find(
			(row) => (row.querySelector('td')?.textContent ?? '').trim() === id,
		) as HTMLTableRowElement;

	it('shows a readable status label while keeping the raw status as data', async () => {
		const fixture = await render(users.approver);
		const status = rowFor(fixture, 'CR-1').querySelector('.cr-status');
		expect(status?.textContent?.trim()).toBe('Pending approval');
		expect(status?.getAttribute('data-status')).toBe('PENDING_APPROVAL');
	});

	it('marks the words after the first in a pill, so a narrow card can hide them without changing the text', async () => {
		const fixture = await render(users.approver);
		const pending = rowFor(fixture, 'CR-1').querySelector('.cr-status');
		expect(pending?.querySelector('.cr-status__rest')?.textContent).toBe(' approval');
		const draft = rowFor(fixture, 'CR-3').querySelector('.cr-status');
		expect(draft?.textContent?.trim()).toBe('Draft');
		expect(draft?.querySelector('.cr-status__rest')).toBeNull();
	});

	it('labels filter options in words but keeps the raw status as their value', async () => {
		const fixture = await render(users.approver);
		const options = Array.from(fixture.nativeElement.querySelectorAll('.cr-list__filter option') as NodeListOf<HTMLOptionElement>);
		const pending = options.find((o) => o.value === 'PENDING_APPROVAL');
		expect(pending?.textContent?.trim()).toBe('Pending approval (1)');
		expect(options[0].textContent?.trim()).toBe('All (3)');
	});

	it('formats each delta with currency and sign', async () => {
		const fixture = await render(users.approver);
		const delta = (id: string) => rowFor(fixture, id).querySelector('.cr-list__delta')?.textContent?.trim();
		expect(delta('CR-1')).toBe('+USD 500.00');
		expect(delta('CR-2')).toBe('USD 0.00');
	});

	it('marks each delta cell with its direction for the tint, matching the sign in the text', async () => {
		const fixture = await render(users.approver);
		const sign = (id: string) => rowFor(fixture, id).querySelector('.cr-list__delta')?.getAttribute('data-sign');
		expect(sign('CR-1')).toBe('up');
		expect(sign('CR-2')).toBe('zero');
	});

	it('renders a real button per row that emits select once when activated', async () => {
		const fixture = await render(users.approver);
		const emitted: string[] = [];
		fixture.componentInstance.select.subscribe((id: string) => emitted.push(id));

		const button = rowFor(fixture, 'CR-2').querySelector('button.cr-list__open') as HTMLButtonElement;
		expect(button.type).toBe('button');
		expect(button.textContent?.trim()).toBe('Replace SKU-B supplier');
		button.click(); // keyboard Enter/Space on a button dispatches this same click event
		expect(emitted).toEqual(['CR-2']);
	});

	it('still emits select when the row itself is clicked', async () => {
		const fixture = await render(users.approver);
		const emitted: string[] = [];
		fixture.componentInstance.select.subscribe((id: string) => emitted.push(id));
		rowFor(fixture, 'CR-3').click();
		expect(emitted).toEqual(['CR-3']);
	});

	it('highlights the selected row and marks it aria-current, and follows selectedId changes', async () => {
		const fixture = await render(users.approver);
		const isCurrent = (id: string) => rowFor(fixture, id).querySelector('.cr-list__open')?.getAttribute('aria-current');

		fixture.componentInstance.selectedId = 'CR-1';
		fixture.detectChanges();
		expect(rowFor(fixture, 'CR-1').classList).toContain('cr-list__row--selected');
		expect(isCurrent('CR-1')).toBe('true');
		expect(isCurrent('CR-2')).toBeNull();

		fixture.componentInstance.selectedId = 'CR-2';
		fixture.detectChanges();
		expect(rowFor(fixture, 'CR-1').classList).not.toContain('cr-list__row--selected');
		expect(isCurrent('CR-1')).toBeNull();
		expect(isCurrent('CR-2')).toBe('true');
	});
});

describe('mergeUpdate', () => {
	const rows = summaries.filter((s) => s.orgCode === 'org-alpha');
	const approvedCr1 = { ...rows[0], status: 'APPROVED' as const, updatedAt: '2026-04-01T00:00:00.000Z' };

	it('replaces only the matching row, keeping order', () => {
		const result = mergeUpdate(rows, approvedCr1);
		expect(result.map((r) => [r.id, r.status])).toEqual([
			['CR-1', 'APPROVED'],
			['CR-2', 'APPLIED'],
			['CR-3', 'DRAFT'],
		]);
		expect(result[1]).toBe(rows[1]);
	});

	it('ignores an update that is older than the row', () => {
		const old = { ...approvedCr1, updatedAt: '2020-01-01T00:00:00.000Z' };
		expect(mergeUpdate(rows, old)[0]).toBe(rows[0]);
	});

	it('copies only the summary fields from a full CrDetail', () => {
		const detail = { ...details['CR-1'], status: 'APPROVED' as const, updatedAt: '2026-04-01T00:00:00.000Z' };
		expect(Object.keys(mergeUpdate(rows, detail)[0]).sort()).toEqual([
			'currency',
			'delta',
			'id',
			'orgCode',
			'status',
			'title',
			'updatedAt',
		]);
	});
});

describe('CrListComponent applyUpdate', () => {
	const rowStatus = (fixture: ComponentFixture<CrListComponent>, id: string): string | undefined =>
		Array.from(fixture.nativeElement.querySelectorAll('.cr-list__row') as NodeListOf<HTMLTableRowElement>)
			.find((row) => (row.querySelector('td')?.textContent ?? '').trim() === id)
			?.querySelector('.cr-status')
			?.textContent?.trim();
	const approvedCr1 = { ...details['CR-1'], status: 'APPROVED' as const, updatedAt: '2026-04-01T00:00:00.000Z' };

	afterEach(() => {
		jest.useRealTimers();
	});

	it('updates the row in place without reloading', async () => {
		const fixture = await render(users.approver);
		const listSpy = jest.spyOn(TestBed.inject(CrApiService), 'listChangeRequests');

		fixture.componentInstance.applyUpdate(approvedCr1);
		fixture.detectChanges();

		expect(rowStatus(fixture, 'CR-1')).toBe('Approved');
		expect(fixture.nativeElement.querySelector('.cr-list__loading')).toBeNull();
		expect(listSpy).not.toHaveBeenCalled();
	});

	it('applies an update that arrives while a slower list load is still in flight', async () => {
		TestBed.configureTestingModule({
			imports: [CrListComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		TestBed.inject(CrApiService).latencyMs = 1000;
		jest.useFakeTimers();
		const fixture = TestBed.createComponent(CrListComponent);
		fixture.detectChanges(); // the load reads the store now, while CR-1 is still pending

		fixture.componentInstance.applyUpdate(approvedCr1);
		await jest.advanceTimersByTimeAsync(1000);
		fixture.detectChanges();

		expect(rowStatus(fixture, 'CR-1')).toBe('Approved'); // not the stale Pending approval from the load
	});
});

describe('countByFilter and filterOptions', () => {
	const filters: StatusFilter[] = ['ALL', 'PENDING_APPROVAL', 'APPLIED', 'REJECTED'];
	const rows = summaries.filter((s) => s.orgCode === 'org-alpha');

	it('counts every row for ALL and each status separately, with 0 for statuses that have none', () => {
		expect(countByFilter(rows, filters)).toEqual({ ALL: 3, PENDING_APPROVAL: 1, APPLIED: 1, REJECTED: 0 });
	});

	it('appends the count to each label when there are counts', () => {
		expect(filterOptions(filters, countByFilter(rows, filters)).map((o) => o.label)).toEqual([
			'All (3)',
			'Pending approval (1)',
			'Applied (1)',
			'Rejected (0)',
		]);
	});

	it('shows plain labels without counts, and keeps the raw value', () => {
		expect(filterOptions(filters, null)).toEqual([
			{ value: 'ALL', label: 'All' },
			{ value: 'PENDING_APPROVAL', label: 'Pending approval' },
			{ value: 'APPLIED', label: 'Applied' },
			{ value: 'REJECTED', label: 'Rejected' },
		]);
	});
});

describe('CrListComponent filter counts', () => {
	const optionText = (fixture: ComponentFixture<CrListComponent>, value: string): string | undefined =>
		Array.from(fixture.nativeElement.querySelectorAll('.cr-list__filter option') as NodeListOf<HTMLOptionElement>)
			.find((o) => o.value === value)
			?.textContent?.trim();

	afterEach(() => {
		jest.useRealTimers();
	});

	it('shows how many rows each status has, counted from the loaded rows', async () => {
		const fixture = await render(users.approver);
		expect(optionText(fixture, 'ALL')).toBe('All (3)');
		expect(optionText(fixture, 'DRAFT')).toBe('Draft (1)');
		expect(optionText(fixture, 'APPROVED')).toBe('Approved (0)');
	});

	it('updates the counts when a row changes status', async () => {
		const fixture = await render(users.approver);
		fixture.componentInstance.applyUpdate({ ...details['CR-1'], status: 'APPROVED', updatedAt: '2026-04-01T00:00:00.000Z' });
		fixture.detectChanges();
		expect(optionText(fixture, 'PENDING_APPROVAL')).toBe('Pending approval (0)');
		expect(optionText(fixture, 'APPROVED')).toBe('Approved (1)');
		expect(optionText(fixture, 'ALL')).toBe('All (3)');
	});

	it('shows no counts while the list is loading, instead of a misleading (0)', async () => {
		TestBed.configureTestingModule({
			imports: [CrListComponent],
			providers: [{ provide: SessionService, useValue: { user: users.approver } }],
		});
		await TestBed.compileComponents();
		TestBed.inject(CrApiService).latencyMs = 1000;
		jest.useFakeTimers();
		const fixture = TestBed.createComponent(CrListComponent);
		fixture.detectChanges();
		expect(optionText(fixture, 'ALL')).toBe('All');
		await jest.advanceTimersByTimeAsync(1000);
		fixture.detectChanges();
		expect(optionText(fixture, 'ALL')).toBe('All (3)');
	});

	it('keeps the chosen option selected when the counts change', async () => {
		const fixture = await render(users.approver);
		const select = fixture.nativeElement.querySelector('.cr-list__filter') as HTMLSelectElement;
		select.value = 'PENDING_APPROVAL';
		select.dispatchEvent(new Event('change'));
		fixture.detectChanges();
		fixture.componentInstance.applyUpdate({ ...details['CR-1'], status: 'APPROVED', updatedAt: '2026-04-01T00:00:00.000Z' });
		fixture.detectChanges();
		expect(select.value).toBe('PENDING_APPROVAL');
	});
});

describe('CrListComponent Refresh', () => {
	const el = (fixture: ComponentFixture<CrListComponent>): HTMLElement => fixture.nativeElement;
	const refreshBtn = (fixture: ComponentFixture<CrListComponent>) =>
		el(fixture).querySelector('button[aria-label="Refresh change requests"]') as HTMLButtonElement;

	it('is a real button named "Refresh change requests"', async () => {
		const fixture = await render(users.approver);
		expect(refreshBtn(fixture).type).toBe('button');
		expect(refreshBtn(fixture).textContent?.trim()).toBe('Refresh');
		expect(refreshBtn(fixture).disabled).toBe(false);
	});

	it('reloads the list through the loading state, keeping the selection and the filter', async () => {
		const fixture = await render(users.approver);
		fixture.componentInstance.selectedId = 'CR-2';
		const select = el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement;
		select.value = 'APPLIED';
		select.dispatchEvent(new Event('change'));
		fixture.detectChanges();
		const listSpy = jest.spyOn(TestBed.inject(CrApiService), 'listChangeRequests');

		refreshBtn(fixture).click();
		fixture.detectChanges();
		expect(listSpy).toHaveBeenCalledTimes(1);
		expect(el(fixture).querySelector('.cr-list__loading')).not.toBeNull();
		expect(refreshBtn(fixture).disabled).toBe(true);

		await flush();
		fixture.detectChanges();
		const rows = Array.from(el(fixture).querySelectorAll('.cr-list__row'));
		expect(rows.map((r) => r.querySelector('td')?.textContent?.trim())).toEqual(['CR-2']);
		expect(rows[0].classList).toContain('cr-list__row--selected');
		expect(select.value).toBe('APPLIED');
		expect(refreshBtn(fixture).disabled).toBe(false);
	});

	it('does not start a second load while one is in flight', async () => {
		const fixture = await render(users.approver);
		const listSpy = jest.spyOn(TestBed.inject(CrApiService), 'listChangeRequests');
		const first = fixture.componentInstance.refresh();
		const second = fixture.componentInstance.refresh(); // a double click, or a direct call
		await Promise.all([first, second]);
		expect(listSpy).toHaveBeenCalledTimes(1);
	});

	it('shows the error state when the refresh fails, and Retry recovers', async () => {
		const fixture = await render(users.approver);
		TestBed.inject(CrApiService).failNext = true;
		refreshBtn(fixture).click();
		await flush();
		fixture.detectChanges();
		expect(el(fixture).querySelector('.cr-list__error')?.textContent).toContain('Network error');
		expect(refreshBtn(fixture).disabled).toBe(false);

		(el(fixture).querySelector('.cr-list__retry') as HTMLButtonElement).click();
		await flush();
		fixture.detectChanges();
		expect(el(fixture).querySelectorAll('.cr-list__row').length).toBe(3);
	});

	it('puts keyboard focus back on Refresh after it reloads, if focus was lost', async () => {
		const fixture = await render(users.approver);
		(document.activeElement as HTMLElement | null)?.blur(); // a disabled button drops focus to <body> in browsers
		await fixture.componentInstance.refresh();
		fixture.detectChanges();
		expect(document.activeElement).toBe(refreshBtn(fixture));
	});

	describe('focus after a slow Refresh (QA-020)', () => {
		afterEach(() => {
			jest.useRealTimers();
		});

		/** Focus Refresh and press it with a 3 s list call; while it is disabled, focus is on <body> as in a browser. */
		async function startSlowRefresh(failNext = false): Promise<ComponentFixture<CrListComponent>> {
			const fixture = await render(users.approver);
			const api = TestBed.inject(CrApiService);
			api.latencyMs = 3000;
			api.failNext = failNext;
			jest.useFakeTimers();
			refreshBtn(fixture).focus();
			refreshBtn(fixture).click();
			// Chrome drops focus to <body> once the button is disabled; jsdom does not, so do it by hand.
			refreshBtn(fixture).blur();
			fixture.detectChanges();
			expect(refreshBtn(fixture).disabled).toBe(true);
			expect(document.activeElement).toBe(document.body);
			return fixture;
		}

		it('puts focus back on Refresh once the slow load has rendered the rows', async () => {
			const fixture = await startSlowRefresh();
			await jest.advanceTimersByTimeAsync(3000);
			fixture.detectChanges();
			expect(el(fixture).querySelectorAll('.cr-list__row').length).toBe(3);
			expect(refreshBtn(fixture).disabled).toBe(false);
			expect(document.activeElement).toBe(refreshBtn(fixture));
		});

		it('moves focus to Retry when the slow load ends in the error state', async () => {
			const fixture = await startSlowRefresh(true);
			await jest.advanceTimersByTimeAsync(3000);
			fixture.detectChanges();
			const retry = el(fixture).querySelector('.cr-list__retry');
			expect(retry).not.toBeNull();
			expect(document.activeElement).toBe(retry);
		});

		it('leaves focus alone if the user moved to another control while it loaded', async () => {
			const fixture = await startSlowRefresh();
			const select = el(fixture).querySelector('.cr-list__filter') as HTMLSelectElement;
			select.focus();
			await jest.advanceTimersByTimeAsync(3000);
			fixture.detectChanges();
			expect(document.activeElement).toBe(select);
		});
	});

	it('ignores a slower, older load that resolves after a newer one (stale response guard)', async () => {
		const fixture = await render(users.approver);
		const api = TestBed.inject(CrApiService);
		let resolveOld: (rows: CrSummary[]) => void = () => undefined;
		const oldRows = summaries.filter((s) => s.orgCode === 'org-alpha');
		jest
			.spyOn(api, 'listChangeRequests')
			.mockImplementationOnce(() => new Promise<CrSummary[]>((resolve) => (resolveOld = resolve)))
			.mockResolvedValueOnce([oldRows[0]]);

		const older = fixture.componentInstance.load();
		const newer = fixture.componentInstance.load();
		await newer;
		resolveOld(oldRows); // the older response arrives last
		await older;
		fixture.detectChanges();

		expect(Array.from(el(fixture).querySelectorAll('.cr-list__row')).map((r) => r.querySelector('td')?.textContent?.trim())).toEqual([
			'CR-1',
		]);
	});
});
