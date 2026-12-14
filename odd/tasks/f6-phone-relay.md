# F6 — Phone ↔ phone

Objective: with the PC as an automatic relay, a phone sends files to another paired phone, and that phone downloads them with resume.
Branch: `feat/f6-phone-relay` (on top of `feat/f5-send`) · Delivery: ask-on-risk, stacked PR after #6 · Runner: `cargo test --workspace`, `npm test` in `apps/desktop`.

## Specs

- **S1** Roadmap F6: "PC as automatic relay: files a phone sends can be offered to the other paired phones; the phone page gets "Send to another device" and shows files waiting for it".
  - Done when: "Phone A sends a file to phone B through the PC without touching the PC; B downloads it with resume".
- **S2** Devices list (server).
  - `GET /api/devices` returns the other paired devices `[{id, name}]`, without the caller.
  - It is behind the token guard. A request without a paired device (the PIN is off, so phones are anonymous) gets `[]`.
- **S3** Relay upload (server).
  - Chunk uploads accept an optional `to=<deviceId>` on `/api/status` and `/api/chunk`.
  - When a file with `to` finishes, it is saved like any upload and also added to the outbox for that device only. Its item carries `from` (the sender's name).
  - An unknown or revoked `to` device, or a sender that is not a paired device, gets `400 {"error":"unknownDevice"}` before anything is written.
  - Ask-before-receiving still applies to the sending phone.
- **S4** Per-device outbox (server).
  - Items the PC adds are for everyone.
  - A relayed item is listed for, and downloadable by, its target device only. Any other token gets `404` on it.
  - A relayed item disappears from the outbox when the PC removes it or the device is revoked.
  - _Assumption:_ a relayed item stays after it is downloaded, so B can download it again, until the PC removes it. The outbox is still in memory (F5).
- **S5** Phone page.
  - Before sending, the phone picks "This PC" (default) or another paired device ("Send to another device"); the list is refreshed when opened.
  - The downloads section shows items for this phone, with "From {name}" on relayed ones.
  - English and Spanish.
- **S6** Desktop. The outbox list in the Send screen shows relayed items with "For {device}" and "From {device}", and they can be removed like any item. English and Spanish.

## Tasks

| ID  | Specs | Route                | Status | Commit           |
| --- | ----- | -------------------- | ------ | ---------------- |
| T1  | S2–S5 | delegated (writer E) | done   | 13ebfd9, 0dfaaa1 |
| T2  | S6    | inline               | done   | eab0ba2          |
| T3  | S1    | inline + verifier    | done   | relay tests      |

## Log

- **L1** (2026-12-13) User: "Sí, agrégala como fase antes de la F6" (the phone-to-phone phase, option 1: the PC as automatic relay), then "Arranca la fase 6".
- **L2** Route: T1 is delegated to one writer under the context backstop, because the parent context is long. T2 depends on T1's API, so it runs after it, inline.
- **L3** Risk: item 2. Per-device visibility of outbox items is an authorization rule, so T1 gets an independent verifier and a review.
- **L4** T1 is done.
  - Writer E wrote the code first, so no RED was observed for its 7 relay tests. The page assertion was observed RED.
  - T2: the RED test "shows who a relayed file is from and for" failed, then passed. Vitest 90/90, desktop Rust 27.
- **L5** Independent verifier: S2, S4 and S5 pass. S3 had one blocker, fixed in 0dfaaa1.
  - Blocker: when the PC already had a file with the same name and size, the sender skipped every chunk and the relay never happened.
  - Fix: status now offers the file, once per device.
  - Also fixed: a repeated `to` was silently ignored; it now gets 400 `unknownDevice`.
  - The verifier's probes became `tests/relay_edges.rs`, 4 tests. RED was observed: 2 failed, then 4 passed.
  - Follow-ups (non-blocking):
    - a device can relay to itself;
    - device names are chosen by the phone, so "From" can be impersonated;
    - a `.part` file is left behind when the target is revoked mid-upload.
  - S1 is covered by HTTP tests that play phones A and B. It was not checked on real phones.
- **L6** Review `review-03f8abceb749f7bd` (risk and reliability lenses) ran with the user's consent ("Revisar este cambio").
  - It found one CRITICAL issue, R1-001, introduced by the L5 fix. Status relayed any finished file whose name and size matched, so a phone could relay another device's file to itself or to an accomplice by guessing those.
  - One bounded correction, 8dd96cd:
    - the PC records which paired device uploaded each file;
    - a relay of a file someone else sent gets `409 {"error":"nameTaken"}`, and the phone page explains it;
    - a device can no longer target itself (400 `unknownDevice`).
  - RED: 2 new tests failed. GREEN: the server suites pass.
  - The targeted validator approved. The review was acknowledged and burned.
  - Advisory items: R1-002 and R3-003/R3-004 in relay.rs, R3-001 in api.rs:137-140, R3-002 in index.html:735-736, R3-005 in desktop lib.rs:316-331.
  - _Assumption change to S3:_ a relay of a file the PC already has works only if the same phone uploaded it before. Otherwise the phone is asked to rename the file.
