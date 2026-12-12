# Implementation Notes

**Orientation (Task 0).** The app has two screens side by side in a demo shell: a list of the current
user's change requests (filterable by status) and a detail pane for the selected CR. The detail shows
what the CR changes (a line-item diff with totals and delta), its approval history, and Approve/Reject.
State lives in the components as a `ViewState` (idle / loading / loaded / error) fed by an org-scoped
mock API; the shell holds the current user and the selected id. Whether an action is allowed depends on
both the CR's status and the user's `cr_a_*` policies.

## 1. What I changed

**Task 1, the two failing tests**
- Diff: `computeDiff` compared only `unitPrice`, so CR-1's quantity change and CR-2's description change
  showed as unchanged. It now compares quantity, unit price and description and records which fields
  changed (used to highlight and announce them).
- Permission: `canApprove` checked only the status, and `canApprovePolicy` ignored scope and org. I
  added `canActOnCr(user, cr)` (same org + a policy whose scope covers this CR) and gate both actions on
  it plus `PENDING_APPROVAL`, through one helper (`actionUnavailableReason`).

**Task 2, list:** status filter on `visibleRows` (pure `filterByStatus`), a separate "no CRs with
status X" state with Clear filter, rows that work with the keyboard, the selected row highlighted, and a
signed, formatted delta.

**Tasks 3/4, detail:** diff panel with added/removed/changed/unchanged rows, totals and signed delta;
timeline oldest-first; Approve/Reject through one `runAction()` path; reject reason validation; a
read-only or wrong-status user sees a disabled Approve with a one-line reason; explicit loading, error
(with Retry) and empty states everywhere. Plus a design pass in plain CSS (tokens, status pills, skeletons,
focus rings, down to ~360px, reduced motion), with status always shown as text, not color alone.

**Problems I found beyond the brief**
- The detail never reloaded when the `id` input changed (loading was only in `ngOnInit`). Now
  `ngOnChanges` reloads.
- Out-of-order responses: a slow CR-1 response could overwrite CR-2. A `loadSeq` counter drops them.
- The mock writes approve/reject to the store *before* `failNext` rejects, so a "failed" action may have
  happened. After a failure I re-read the CR and reconcile instead of letting the user retry blindly.
- The mock has no status guard (approving an APPROVED CR "succeeds" again), so the UI must block
  invalid and duplicate actions itself.
- `get diff()` rebuilt the rows on every change detection, so `*ngFor` recreated the DOM. The view data
  is now built once per load.
- The list went stale after an action, including when the result arrived after I had switched to another
  CR (QA-006). The detail now emits the server's copy even when the result is stale for the pane.

**Task 5:** see Testing strategy. I also added a `format:check` script and the demo shell's Latency /
Fail next request controls, so slow and failing calls can be shown without devtools.

**Reviewer UX improvements (after an outside review)**
- List: the selected CR stays listed (with "Doesn't match the filter") when its status leaves the
  active filter; status options show counts; a Refresh button reloads the list.
- Detail: a hint explains why Reject is disabled; each diff line shows its signed difference; changed
  lines come first and unchanged ones collapse behind "Show N unchanged"; a warning appears if the
  server's totals disagree with the line items; on wide screens the decision panel stays in view.
- I chose not to hide Approve for read-only users: the provided test expects it disabled, and the
  one-line reason explains it (D1).

## 2. Component & state model

- **List** keeps `ViewState<CrSummary[]>` and a `statusFilter`; `visibleRows` is derived from them by
  the pure `filterKeeping()`, which also keeps the selected row if its status changed while it was on
  screen. The filter options and their counts are rebuilt once per state change, and its own `loadSeq`
  drops stale responses when Refresh or Retry overlap.
- **Detail** keeps `state: ViewState<CrDetailView>`. `CrDetailView` is built once per load by the pure
  `buildDetailView(cr)`: the CR, diff rows (changed fields, line totals), totals and delta, sorted timeline.
  The template binds to these arrays, which stay the same until the next load.
- **`action: ActionState`** is a discriminated union instead of loose booleans: `idle`,
  `submitting(kind)`, `reconciling` (re-reading after a failure), `failed` (CR unchanged, retry is safe),
  `unconfirmed` (the re-read failed too, user must reload), `reconciled` (the CR did change), `succeeded`.
  `submitting`, `actionsLocked`, `actionError` and the button labels are getters derived from it.
- **`loadSeq`** is incremented by every load; any response (load, action or re-read) is applied to the
  pane only if no newer load started since.
- **Data flow:** mock API -> component method (`load`, `runAction`) -> typed state -> template. The
  template reads named state only; the logic lives in pure functions with their own tests.
- **Shell wiring:** the detail's `(changed)` output goes to `list.applyUpdate()`, which replaces a row
  only if the incoming `updatedAt` is newer. Every successful detail load emits too, so reopening a CR
  corrects its row.

## 3. Invariants I keep

| Invariant | How / where |
|---|---|
| No enabled action without the right status **and** policy | `actionUnavailableReason` -> `canApprove`/`canReject`; checked in the methods and in the template's `[disabled]`/`*ngIf` |
| At most one action request in flight | `actionsLocked` guard at the top of `runAction()`, not only the disabled button |
| Stale responses never repaint the pane | `loadSeq` check in `load()`, `runAction()`, `afterActionFailed()` |
| A failed write is re-read before any retry | `afterActionFailed()`: actions stay locked until the re-read ends; `unconfirmed` requires Reload |
| The list never rolls back to older data | `mergeUpdate()`: newer `updatedAt` wins |
| Reject reason is trimmed, non-blank, at most 500 chars | Validators on the `FormControl`; `.trim()` on send; error on touched or submit attempt |
| Timeline is oldest-first without mutating the response | `sortTimeline()` sorts a copy (stable; bad dates sort last) |
| Totals and delta are consistent with the diff | Both computed from the line items in `buildDetailView()`; a warning shows if the server's totals differ |
| The open CR never vanishes from the list because its own status changed | `filterKeeping()` keeps it, marked "Doesn't match the filter" |

## 4. Testing strategy

- **Pure unit tests** for the logic: diff, permissions, view builder, timeline sort, reconcile outcome,
  validators, money formatting, list filter and merge.
- **DOM tests (TestBed)** for what a user sees and can do: list states and filter, disabled buttons and
  their reasons, error text, row order, action flows, double clicks, switching CR mid-call, focus after
  actions, shell wiring between detail and list.
- **Deterministic:** I drive the mock's `failNext` and `latencyMs`, use deferred promises I resolve
  myself, and fake timers where time must pass. One exception: the shell tests for "switch CR while
  an action is in flight" use a 20 ms mock latency and short real waits; fast, but worth moving to fake timers.
- Bug fixes come with tests that pin them. I checked the main ones by putting the bug back: diff
  comparing only `unitPrice` (11 tests fail), permission checking status only (11 fail), and an action
  result after switching CR not reaching the list, QA-006 (2 fail). 240 tests pass in total.
- **Skipped:** no real screen reader (only the accessibility tree), the empty-org state is not reachable
  with the fixtures (covered only by a component test with a stubbed API), no end-to-end tests.

## 5. Assumptions and decisions

Decisions D1-D8 (the ones section 6 refers to):

- **D1 read-only user:** sees Approve disabled with a one-line reason; the reject form is hidden.
- **D2 scopes:** `cr_a_o` = any CR in the user's org; `cr_a_u` = CRs the user created (from the CREATE
  audit entry); `cr_a_w` grants nothing, because the model has no workspace, so it fails closed.
- **D3 reject:** needs the same authority as approve (there is no separate reject policy).
- **D4 failed action:** show the error, keep the CR on screen, re-read it and show its real status
  before allowing a retry (the mock may have applied the action before failing).
- **D5 totals:** computed from the line items (quantity x unit price, rounded to cents), not from the response.
- **D6 demo controls:** Latency and Fail next request live in the demo shell only; components and the
  mock are unchanged.
- **D7 formatting:** Prettier on the provided files as a separate formatting-only commit.
- **D8 format script:** a `format:check` script in `package.json`, so the formatting check is one command.

Other assumptions:

- If an action finishes after the user switched to another CR, I update the list silently; I show no
  notice in the new CR's pane.
- The brief grades state, permissions, unhappy paths and tests, so I did behavior first and the design
  pass after it, in plain CSS with no UI kit, and never letting styling hide state.

## 6. Where I used AI

I used Claude Code as a pair programmer, organized as agents: one for implementation and tests, one
for reviewing the API and async behavior, and one that tested the running app in the browser and filed
issues. I made the decisions (D1-D8), reviewed every change, ran the checks myself, and can explain and
modify all of it.

## 7. What I'd improve with more time

- A real `HttpClient` with Observables and `switchMap` instead of the request counter.
- Routing and deep links (`/cr/:id`), so a CR can be shared and survives a reload.
- A confirmation step for Approve, and the decision panel in view at 1280px too (today only from ~1500px).
- End-to-end tests (Playwright) and visual regression tests for the design.
- Translatable status labels and messages (i18n).
- Run the Prettier check on HTML and CSS too, not only `.ts`.
