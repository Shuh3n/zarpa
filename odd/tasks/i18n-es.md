# Spanish language

Objective: the desktop app and the phone page work in Spanish as well as English.
Branch: `feat/i18n-es` (on top of `feat/f3-desktop-ui`) · Delivery: ask-on-risk · Runner: `npm test`, `cargo test --workspace`.

## Specs

- **S1** User: "Agrega IDIOMA español."
- **S2** Desktop: every visible text and accessible label has an English and a Spanish version. The gallery is dev-only and stays in English. Settings has a language choice: System, English, Español. It applies at once and is remembered. "System" follows the Windows language (Spanish if it starts with `es`, otherwise English).
- **S3** Errors from Rust reach the UI as codes with data, not English sentences, so they can be shown in either language.
- **S4** Phone page: Spanish when the phone's browser language starts with `es`, English otherwise.
- **S5** Dates in History use the chosen language.

## Tasks

| ID  | Specs  | Route  | Status | Commit  |
| --- | ------ | ------ | ------ | ------- |
| T1  | S3     | inline | done   | 8b5d1e0 |
| T2  | S2, S5 | inline | done   | (this)  |
| T3  | S4     | inline | done   | a647cd3 |

## Log

- **L1** (2026-12-13) User: "Está bien, Agrega IDIOMA español. Sigue con la fase 4." Spanish goes first, so F4's new texts are written in both languages from the start.
- **L2** Route: inline. No dependency: a small typed dictionary, where TypeScript enforces that Spanish has every English key. Language preference lives in the webview's `localStorage` (UI-only setting).
- **L3** RED observed for the Rust error codes (3 compile errors), the i18n suites, and the Spanish phone page test. GREEN: 14 desktop Rust tests, 59 Vitest tests (including a full Receive render in Spanish), and 18 server API tests.
- **L4** Phone page checked in the browser at `?lang=es`: static texts are in Spanish, and a real 1.5 MB upload showed "1/1 listos, 1 bien" and "listo · 1.5 MB". The test file was removed. The desktop window in Spanish has not been looked at yet.
