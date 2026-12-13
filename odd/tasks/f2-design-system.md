# F2 — Design system

Objective: reusable, animated UI atoms that enforce the roadmap's UI rules, a gallery that shows every animated state, and the Receive panel moved onto them.
Branch: `feat/f2-design-system` (on top of `feat/f1-core-port`) · Delivery: ask-on-risk · Runner: `npm test` (Vitest + Testing Library), `npm run lint`, `npm run typecheck`.

## Specs

- **S1** UI rules from the user: "el scroll estilizado no el genérico, que si se abren/cierran modales que sea animado, no de golpe, si se expanden/colapsan cards que sea animado smooth, y los hovers de los btns sean animado al igual de cambios de pantallas y páginas."
- **S2** Motion tokens: durations and easings defined once (`design/tokens.css` + `src/ui/motion.ts`); components never hardcode them. `prefers-reduced-motion` turns movement off and keeps opacity only.
- **S3** Button: primary / ghost / danger variants; hover, press and focus are animated; disabled state.
- **S4** Card: optional expandable body that animates height open and closed; header is a button with `aria-expanded`.
- **S5** Modal: backdrop fade + panel scale/slide on open **and** close; `Esc` and backdrop click close it; focus moves into the modal, stays trapped, and returns to the opener on close.
- **S6** Toast: slides in, auto-dismisses, slides out; can be dismissed by hand; announced to screen readers.
- **S7** ProgressBar: width animates (never jumps); states active / success / warning / error.
- **S8** Screen transitions: switching screens fades + slides (exit then enter).
- **S9** Local fonts (Inter, Space Grotesk, JetBrains Mono) bundled with the app; no network.
- **S10** Gallery screen (dev builds only) shows every component and state from S3–S8. Roadmap: "Storybook-like gallery page shows every animated state".

## Tasks

| ID  | Specs           | Route  | Status | Commit  |
| --- | --------------- | ------ | ------ | ------- |
| T1  | S2, S9, tooling | inline | done   | 044fed9 |
| T2  | S3, S4, S7      | inline | done   | 044fed9 |
| T3  | S5, S6          | inline | done   | 044fed9 |
| T4  | S8, S10         | inline | done   | da5563a |
| T5  | S1 (Receive)    | inline | done   | da5563a |

## Log

- **L1** (2026-12-13) User: "arranca la fase 2". Original rules quoted in S1 (first message of the session).
- **L2** Route: inline (single writer, components share tokens). Engram mirror pending: project name ambiguous (`files-sender` vs `zarpa`).
- **L3** RED observed: 10 failing (Button, ProgressBar, Card), then 10 failing (Modal, Toast). GREEN: 26 Vitest tests (atoms, Screen, ReceivePanel).
- **L4** Checked in the browser: gallery renders with local fonts; card expands; modal opens animated, Escape closes it and focus returns to the opener. Motion respects the OS "reduce motion" setting through `MotionConfig reducedMotion="user"` and the CSS tokens.
- **L5** F1 review (lineage review-189e0ef854ba56f5) approved and acknowledged; 11 non-blocking findings (8 warnings, 3 suggestions) left for later.
- **L6** F2 review (lineage review-bc8fb4074468645d, lenses readability + reliability) approved and acknowledged. 9 non-blocking findings for later, 3 of them warnings: ProgressBar.tsx:30, Modal focus trap when focus leaves the panel (Modal.tsx:62-70), untested serverInfo catch.
