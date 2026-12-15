# UI — Home redesign and polish

Objective: a home screen with two cards (Receive, Send), receiving only while it is turned on, and a cleaner, more polished UI (dropdown, checkboxes, icons, PIN countdown).
Branch: `feat/ui-home-redesign` · Delivery: ask-on-risk · Runner: `cargo test --workspace`, `npm test` in `apps/desktop`.

## Specs

- **S1** Remove the Design tab: "Quita la pestaña de DESIGN porque no es necesaria."
- **S2** Fewer addresses: "Por qué hay tantas opciones de IP? se ve aparatoso y no tan minimalista." / "lo de que sean tantas IP creo que es un poco innecesario, o sea, hace que sea estorboso y organiza mejor como todas las cosas." The receive view shows one main address with its QR. The other addresses are folded away behind a disclosure.
- **S3** Custom dropdown: "Estiliza el Dropdown de toda la APP, que no sea el genérico". Every `<select>` in the app is replaced by a styled, keyboard-accessible listbox.
- **S4** Animated checkbox: "Anima cuando se activa/deselecciona un check".
- **S5** Spinner clipping: "Se ve cortado el circulo de carga." This is the "Looking for PCs on your network…" pulse on the Send screen.
- **S6** Home: "Haz que la página home sea como dos botones de recibir, enviar y como con unas, son dos cards de diferentes colores con iconos y que al presionar ahí sí aparezca como el que se habilitó el computador para recibir, no que esté recibiendo todo el tiempo, sino que se habilitó para recibir."
  - Decision (user, 2026-12-14): "Bloquear subidas". The server keeps running for the outbox and pairing, but it refuses incoming files (`/api/status` and `/api/chunk` to this PC) until receiving is turned on. Phone-to-phone relays are not affected. Receiving starts off on every launch.
- **S7** Rotating PIN: "El pin to pair, que el pin cambie cada 30 segundos y que haya como un círculo que muestre cuánto tiempo falta para que se quite."
- **S8** Incoming only when active: "lo de incoming, que pues salga solo cuando ya realmente empezó una transferencia."
- **S9** Icons: "El historial, agrégale iconos, en settings agrega iconos también para que sea un poco más ameno de leer".

## Tasks

| ID  | Specs                           | Route  | Status                                                                | Commit  |
| --- | ------------------------------- | ------ | --------------------------------------------------------------------- | ------- |
| T1  | S6 (backend gate)               | inline | done — RED (missing methods) → GREEN, `cargo test -p zarpa-server` ok | b979ce6 |
| T2  | S1, S6 (home + nav), S2, S7, S8 | inline | done — 121 vitest ok                                                  | 3a335c9 |
| T3  | S3, S4, S5, S9                  | inline | done — Select/Checkbox RED → GREEN                                    | c036820 |

Risk: T1 is item 2 (upload guard).

## Log

- **L1** (2026-12-14) User: "Quita la pestaña de DESIGN porque no es necesaria. Por qué hay tantas opciones de IP? se ve aparatoso y no tan minimalista. Estiliza el Dropdown de toda la APP, que no sea el genérico Anima cuando se activa/deselecciona un check Se ve cortado el circulo de carga. Haz que la página home sea como dos botones de recibir, enviar y como con unas, son dos cards de diferentes colores con iconos y que al presionar ahí sí aparezca como el que se habilitó el computador para recibir, no que esté recibiendo todo el tiempo, sino que se habilitó para recibir. Y creo que lo de que sean tantas IP creo que es un poco innecesario, o sea, hace que sea estorboso y organiza mejor como todas las cosas. El pin to pair, que el pin cambie cada 30 segundos y que haya como un círculo que muestre cuánto tiempo falta para que se quite. Y lo de incoming, que pues salga solo cuando ya realmente empezó una transferencia. El historial, agrégale iconos, en settings agrega iconos también para que sea un poco más ameno de leer y"
- **L2** (2026-12-14) The same server also serves the outbox and pairing. User chose "Bloquear subidas (Recomendado)".
- **L3** (2026-12-14) Turning receiving on issues a fresh PIN, so each session starts its 30 s count from zero. The PIN timestamp is taken when the window sees the new PIN (an event callback), because React forbids `Date.now()` during render. The 403 for `notReceiving` reuses the existing "not accepted" path in the client and the phone page; only the copy now says to turn Receive on.
- **L4** (2026-12-14) Checks: `cargo test -p zarpa-server` ok, `cargo test -p zarpa-desktop` 27 ok, `npm test` 121 ok, tsc and eslint clean, impeccable detector reports only a pre-existing toast border (`ui.css:276`). Home screenshot checked in the running app. The receive view, dropdown and checkbox were not clicked through in the real window. Independent verifier launched for T1 (risk item 2).
- **L5** (2026-12-14) Independent verifier on T1: no blockers. Layer order is token → target → receiving → approval, and only `/api/status` and `/api/chunk` write to disk. The `receiving` flag survives server restarts because `Access` is shared. Caveat: relayed files still land in this PC's store and history while receiving is off. This matches S6 as written. Parent spot check: `cargo test -p zarpa-server --test relay` ok.
- **L6** (2026-12-14) User: "Anima que el circulo del tiempo del PIN no haga saltos sino que sea fluido. Y que el pin sea primero que el adress. Que la página de SEND también tenga el LOGO y mensaje como Agrega btn de REGRESAR en las páginas de send receive." Their screenshot also showed the language list clipped by its card. Done: the ring's start offset is now read once per PIN (it was recomputed every second, which restarted the CSS animation), the PIN comes before the address, a shared ScreenHeader (back button, badge, title, hint) is used on Send and Receive, and the Select list renders in a fixed-position portal. 125 vitest ok.
