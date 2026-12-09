import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CrListComponent } from '../components/cr-list/cr-list.component';
import { CrDetailComponent } from '../components/cr-detail/cr-detail.component';
import { SessionService } from '../session/session.service';
import { users } from '../api/fixtures';
import { CrApiService } from '../api/cr-api.service';
import { ReqUser } from '../models/cr.models';

/** Latency choices for the demo control, in ms (the mock API's `latencyMs`). */
export const DEMO_LATENCIES: readonly { ms: number; label: string }[] = [
	{ ms: 0, label: 'None' },
	{ ms: 1500, label: '1.5 s' },
	{ ms: 3000, label: '3 s' },
];

/** Text for an "Acting as" option: who, which fixture role, which org. E.g. 'mona · approver · org-alpha'. */
export function userOptionLabel(key: string, user: ReqUser): string {
	return `${user.id} · ${key} · ${user.orgCode}`;
}

/**
 * Demo app shell that hosts the list + detail screens so you can click through the UI in a browser
 * (run `npm start`). The "Acting as" switcher changes the current user via SessionService and reloads
 * both panes — handy for demoing permission-aware action states in your walkthrough video.
 *
 * This shell is just glue for the demo; the exercise is the list/detail components and their templates.
 */
@Component({
	selector: 'app-root',
	standalone: true,
	imports: [CommonModule, CrListComponent, CrDetailComponent],
	templateUrl: './app.component.html',
})
export class AppComponent {
	readonly users = users;
	readonly userOptions = Object.keys(users).map((key) => ({ key, label: userOptionLabel(key, users[key]) }));
	selectedId: string | null = 'CR-1';
	show = true;

	readonly latencies = DEMO_LATENCIES;

	constructor(public readonly session: SessionService, private readonly api: CrApiService) {}

	/**
	 * Demo-only controls (decision D6). They write the mock API's two public switches, which the
	 * reviewer components never see. The API is a root singleton, so a setting affects every pane.
	 */
	get latencyMs(): number {
		return this.api.latencyMs;
	}

	setLatency(value: string): void {
		const ms = Number(value);
		this.api.latencyMs = this.latencies.some((l) => l.ms === ms) ? ms : 0;
	}

	/** Read back from the API on every change detection, so the box unticks itself once a call consumes it. */
	get failNext(): boolean {
		return this.api.failNext;
	}

	setFailNext(checked: boolean): void {
		this.api.failNext = checked;
	}

	/**
	 * Switch the acting user. The selection is cleared because the previous CR may belong to another
	 * org (the API would answer "Not found") and the user never picked it; the detail pane shows a
	 * "Select a change request" prompt until they choose a row from their own list.
	 */
	switchUser(key: string): void {
		this.session.user = users[key];
		this.selectedId = null;
		this.reload();
	}

	onSelect(id: string): void {
		this.selectedId = id;
	}

	/** Destroy + recreate the panes so they re-load as the newly selected user. */
	private reload(): void {
		this.show = false;
		setTimeout(() => (this.show = true));
	}
}
