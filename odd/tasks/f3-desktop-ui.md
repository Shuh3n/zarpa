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

| ID  | Specs      | Route  | Status | Commit  |
| --- | ---------- | ------ | ------ | ------- |
| T1  | S2         | inline | done   | 1e754aa |
| T2  | S4, S5     | inline | done   | 04d4041 |
| T3  | S3, S6, S7 | inline | done   | 4cf6d9a |
| T4  | S4, S5, S7 | inline | done   | 4cf6d9a |

## Log

- **L1** (2026-12-13) User: "Arranca la fase 3".
- **L2** Route: inline. No writer trigger: the units share the event types and Tauri state. Expected risk: item 5 (new dependencies: `qrcode`, `tauri-plugin-dialog`) and item 4 (server restart and shutdown).
- **L3** RED observed: server event tests (compile), 11 desktop Rust tests (`todo!()`), and 5 frontend suites. GREEN: 6 server event tests, 12 desktop tests, 45 Vitest tests. The 1 MiB intra-chunk progress test was written after the code.
- **L4** End to end against the running dev app: uploaded `zarpa-e2e3/folder/a.bin` (3 MB) in two chunks through `127.0.0.1:8000`. The SSE stream showed progress at 1.3 MB, 2 MB and 3 MB plus completion; the file is byte-identical; `history.json` got the entry. Test file removed afterwards. Not checked: the window UI itself, a save in Settings, and a real iPhone.
- **L5** Stopping the server waits 3 s for open requests, then drops it, because SSE streams never end on their own.
- **L6** Independent verifier (sonnet): no blockers. S2–S6 PASS, S7 PASS by reading the code only, S1 PARTIAL (no iPhone run). On Windows, stopping the server frees the port even with an open SSE stream or a chunk still arriving. Fixed from its advisories:
  - the event forwarder now starts after the app state exists;
  - a finished file sent again shows as a new transfer;
  - a settings disk-write failure no longer reports the save as failed.

  Added its two regression tests: stopping with a live event stream, and restarting the previous settings after a failed start. Left as known and minor: the 3 s restart delay while an SSE client is connected; mid-chunk progress for a body longer than declared; history events lost if the forwarder lags past 1024 events.

- **L7** Automated review offered (high risk, item 4 named); the user chose "Omitir esta vez". No review record for this change.
- **L8** (2026-12-13) User: "Está bien, pero cuando se hace una conexión con un dispositivo debería como aparece más arriba los de las actualizaciones, o es mejor que quede así? Porque tengo que bajar un poco para ver los incoming". Agreed design: while transfers exist, Incoming moves to the top with an animation, and the QR and addresses fold into an expandable "Connect another device" card. "Clear finished" empties the finished ones; with an empty list the initial layout returns. User: "Sí, impleméntalo así". RED: 4 tests; GREEN: 51 Vitest tests.
