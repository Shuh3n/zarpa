# F4 — Security

Objective: only devices paired with a PIN shown on the PC can send files; uploads that do not fit on disk are refused up front.
Branch: `feat/f4-security` (on top of `feat/i18n-es`) · Delivery: ask-on-risk · Runner: `cargo test --workspace`, `npm test`.

## Specs

- **S1** Roadmap F4: "PIN pairing, session tokens, optional "accept incoming?" modal, upload size/disk checks". Done when: "Unpaired client gets 401; tests for it".
- **S2** Pairing: the PC shows a 6-digit PIN. The phone page asks for it (`POST /api/pair` with `{pin, name}`). A correct PIN returns a random session token, also set as an `HttpOnly; SameSite=Strict` cookie. The PIN changes after every successful pairing, and the user can ask for a new one.
- **S3** Every upload API (`/api/status`, `/api/chunk`, `/api/events`) answers `401 {"error":"unpaired"}` without a valid token (cookie or `Authorization: Bearer`). The page `/`, `/tokens.css`, `/api/pair` and `/api/session` stay public.
- **S4** Guessing: after 5 wrong PINs, pairing is locked for 30 s (`429` with `retryAfter`). PINs are compared in constant time.
- **S5** Paired devices are remembered across restarts and can be revoked from Settings. A revoked token gets 401 at once.
- **S6** Settings has "Require PIN" (on by default). Off means any device on the network can send, as in F3.
- **S7** Disk check: a chunk whose remaining upload does not fit in the destination's free space gets `507 {"error":"diskFull"}`. The phone page stops that file and says the PC disk is full.
- **S8** All new texts in English and Spanish (follows `odd/tasks/i18n-es.md`).
- **S9** Optional "accept incoming?" modal. The user's answer was: "Yes, add it". Settings has "Ask before receiving", off by default. When it is on, the first `GET /api/status` from a device waits up to 60 s for the PC. The desktop shows a modal "{from} wants to send files" with Accept and Decline. Accept lets that device send until it has been idle for 5 minutes. Decline, or no answer in time, gives `403 {"error":"declined"}`. A chunk from a device that has not been accepted gets `403 {"error":"notAccepted"}`. The phone page stops and says the PC did not accept the files. Devices are keyed by their paired device, or by IP address when no PIN is required.

## Tasks

| ID  | Specs          | Route  | Status | Commit                                      |
| --- | -------------- | ------ | ------ | ------------------------------------------- |
| T1  | S2, S3, S4, S7 | inline | done   | 2d78278                                     |
| T2  | S5, S6         | inline | done   | 694b58a                                     |
| T3  | S2, S6, S8     | inline | done   | 37c74d4                                     |
| T4  | S2, S7, S8     | inline | done   | a52479c                                     |
| T5  | S8, S9         | inline | done   | bddb5f5, 889ed97, 0b3e4da, c7fb952, 3cd7d13 |

T1 = server access control and disk check. T2 = desktop persistence and commands. T3 = desktop UI (PIN on Receive, Require PIN and devices in Settings). T4 = phone page PIN screen. T5 = accept-incoming approval gate, setting, modal and phone message.

## Log

- **L1** (2026-12-13) User: "Está bien, Agrega IDIOMA español. Sigue con la fase 4."
- **L2** Risk: item 2 (security: auth, tokens, guards) and item 1 (new persisted `devices.json`, plus a `requirePin` field added to settings with a default). Gets an independent verifier. Route: inline.
- **L3** Known limit: traffic is plain HTTP on the LAN, so someone sniffing the same Wi-Fi could copy a token. HTTPS with a self-signed certificate is a later decision. Tokens are stored in plain text in the user's app data folder.
- **L4** RED observed for each task (missing `Access`/`router_with`, missing `require_pin`, 5 failing UI tests, phone page checks). GREEN: server 18 api + 12 auth + 6 events, desktop 15, Vitest 64; clippy and fmt clean.
- **L5** Checked against the running dev app at `?lang=es`: the page shows the PIN form; a wrong PIN shows "Ese PIN no es correcto…"; `PUT /api/chunk` and `GET /api/status` without a token answer 401 `{"error":"unpaired"}`. Pairing with the real PIN from the window and the desktop PIN/devices UI were not checked by hand.
- **L6** Independent verifier (sonnet): no blockers; S1-S8 PASS, S9 is still an assumption. One advisory was fixed in c447dff: devices.json is now saved once when the watcher starts. Remaining advisories, not blocking: a live SSE stream or a chunk already in flight survives revocation until it ends; the wrong-PIN counter never decays; tokens travel over plain HTTP (see L3).
- **L7** RDD: the assessment came back high (item 2) and the user chose "Revisar este cambio". A 3-lens review (risk, resilience, reliability) of feat/i18n-es..c447dff was approved, and acknowledgement `review-2aca4b0f5a405cf1` has burned that authority. It left 8 non-blocking findings (R1-001/002, R3-001..003, R4-001..003) for later work.
- **L8** (2026-12-13) User on the accept-incoming modal: "Yes, add it". S9 rewritten from an assumption to a requirement, and T5 opened.
- **L9** T5 is GREEN: server approval tests 11, desktop 15, Vitest 69. The independent verifier found 2 defects, both fixed in 3cd7d13 with regression tests. (1) Turning the setting off and back on left waiting devices accepted. (2) A question stayed open forever after the phone hung up. Non-blocking: every request brings the window forward; the accepted list is never pruned; with no PIN required, each IP address can open its own question. The verifier's scratch directory was removed. The modal was not checked by hand in the real window.
- **L10** RDD: the assessment came back high (item 2) and the user chose "Revisar este cambio". The 3-lens review of fa7ccb7..HEAD was approved, and acknowledgement `review-714f9b0501ce2f07` has burned that authority. It left 9 non-blocking findings (R1-001, R3-001..005, R4-001..003) for later work.
- **L11** (2026-12-13) Manual test in the running dev app, after the user asked "Prueba a mano y haz push". Results:
  - Pairing worked. A window capture showed PIN 716 349. Typing it on the phone page at `?lang=es` paired the browser, after which `/api/session` returned `paired: true` and the window showed a new PIN, 958 474. The device was saved to devices.json as "Windows PC".
  - With Ask before receiving on, an upload from the paired page made the real window show the modal "Windows PC wants to send files / Starting with zarpa-accept-test/prueba-aceptar.bin (195.3 KB)".
  - Left unanswered, the request timed out after 60 s. The modal closed, and the phone showed "El PC no aceptó los archivos." with the second file marked "no enviado". Nothing was saved.
  - Not done by hand: clicking Accept, Decline, Settings or the device list. The PC screen was locked (LockApp was under the cursor), so these clicks were not attempted.
  - The dev app had crashed with a stack overflow because the watcher compiled a broken intermediate build; it was restarted. After the test, the settings file and the test device were removed.
