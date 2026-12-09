# Implementation Notes

> Fill this in as part of your submission. 1–2 pages, bullet points are fine. Delete these
> instructions before submitting.

## 1. What I changed
<!-- Grouped by task: bugs fixed and features implemented (component + template). -->

- Design pass (beyond the brief, plain CSS, no new dependencies): design tokens as CSS custom
  properties in `src/styles/tokens.css`, global stylesheets per area (`base`, `components`, `shell`,
  `list`, `detail`) loaded from `angular.json`. Status pills, diff kind badges and callouts always
  carry text, not color alone; skeletons are `aria-hidden` next to the existing `role="status"`
  text; focus rings, reduced motion and narrow screens (down to ~360px) are handled.

## 2. Component & state model
<!-- The screens, the view-state each component exposes, and how data flows from the mock API into the
template. -->

-

## 3. Invariants I keep
<!-- Which properties the UI guarantees, and where in the component/template each is enforced. -->

| Invariant | How / where |
|---|---|

## 4. Testing strategy
<!-- What you tested (component/DOM vs pure) and why; what you deliberately skipped given the budget. -->

-

## 5. Assumptions
<!-- Where the requirements left room for interpretation, the calls you made and why. -->

-

## 6. Where I used AI
-

## 7. What I'd improve with more time
-
