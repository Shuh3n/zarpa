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

| ID  | Specs | Route                | Status  | Commit |
| --- | ----- | -------------------- | ------- | ------ |
| T1  | S2–S5 | delegated (writer E) | pending |        |
| T2  | S6    | inline               | pending |        |
| T3  | S1    | inline + verifier    | pending |        |

## Log

- **L1** (2026-12-13) User: "Sí, agrégala como fase antes de la F6" (the phone-to-phone phase, option 1: the PC as automatic relay), then "Arranca la fase 6".
- **L2** Route: T1 is delegated to one writer under the context backstop, because the parent context is long. T2 depends on T1's API, so it runs after it, inline.
- **L3** Risk: item 2. Per-device visibility of outbox items is an authorization rule, so T1 gets an independent verifier and a review.
