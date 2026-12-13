# F3 — Desktop UI

Objective: Receive, History and Settings screens wired to the server through Tauri commands and live transfer events.
Branch: `feat/f3-desktop-ui` (on top of `feat/f2-design-system`) · Delivery: ask-on-risk · Runner: `cargo test --workspace`, `npm test`, `npm run lint`, `npm run typecheck`.

## Specs

- **S1** Roadmap F3: "Receive, History, Settings screens wired via Tauri commands + SSE". Done when: "Receive a folder from iPhone over USB with live progress".
- **S2** Live events: the server publishes transfer events (progress, completed) on an in-process bus and on `GET /api/events` (Server-Sent Events, roadmap API v1). The desktop forwards them to the UI as Tauri events.
- **S3** Receive (home), from roadmap §6: "big QR + addresses grouped by link type (Wi-Fi / Cable / USB iPhone / USB Android), PIN, live incoming transfers." PIN is F4. F3 groups the link types the app detects today: iPhone USB and network.
- **S4** History, from roadmap §6: "received/sent list, open file / open folder." F3 records received files (sending is F5), persists them across restarts, shows each file in its folder, and can clear the list after a confirmation.
- **S5** Settings, from roadmap §6: "destination folder, port, require PIN, auto-accept, theme, start with Windows." F3 covers destination folder and port. Saving them restarts the server. Require PIN and auto-accept belong to F4. _Assumption:_ theme and start with Windows move to F6, since there is only one theme and autostart needs a new plugin.
- **S6** Firewall help modal (roadmap §6 modals and §8 risks): reachable from Receive and explains how to allow Zarpa on private networks.
- **S7** Every screen follows the UI rules from F2 (animated modals, cards, hovers and screen changes) and uses the F2 atoms.

## Tasks

| ID  | Specs      | Route  | Status  | Commit |
| --- | ---------- | ------ | ------- | ------ |
| T1  | S2         | inline | pending |        |
| T2  | S4, S5     | inline | pending |        |
| T3  | S3, S6, S7 | inline | pending |        |
| T4  | S4, S5, S7 | inline | pending |        |

## Log

- **L1** (2026-12-13) User: "Arranca la fase 3".
- **L2** Route: inline. No writer trigger: the units share the event types and Tauri state. Expected risk: item 5 (new dependencies: `qrcode`, `tauri-plugin-dialog`) and item 4 (server restart and shutdown).
