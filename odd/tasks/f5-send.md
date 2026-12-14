# F5 — Send

Objective: the PC offers files to phones (outbox with resumable downloads) and sends files to another Zarpa PC found by mDNS, resuming after a disconnect.
Branch: `feat/f5-send` (on top of `feat/f4-security`) · Delivery: ask-on-risk, stacked PRs like F1-F4 · Runner: `cargo test --workspace`, `npm test` in `apps/desktop`.

## Specs

- **S1** Roadmap F5: "Outbox + `Range` downloads (PC → phone), mDNS + PC ↔ PC send". Done when: "Send 5 GB PC → PC over cable, resume after unplugging".
- **S2** Outbox (server). The PC adds files to an outbox.
  - `GET /api/outbox` lists `[{id, name, size}]`.
  - `GET /api/outbox/{id}` streams the file with `Accept-Ranges: bytes` and `Content-Disposition: attachment`. It answers one `Range: bytes=a-b`, `a-` or `-n` with `206` and `Content-Range`, and an unsatisfiable range with `416`. An unknown id gets `404`.
  - Both routes need a paired token, the same as uploads (401 otherwise). Ask-before-receiving does not apply to downloads.
  - Only files the PC added are served, under random ids; a removed item stops being served at once.
  - _Assumption:_ the outbox lives in memory and is empty after a restart.
- **S3** Phone page: a "Downloads from the PC" section lists the outbox once paired and refreshes it every 5 s. Each item is a download link with its size. English and Spanish.
- **S4** Discovery. Each PC announces `_zarpa._tcp.local.` with its port and TXT `id` (a stable random id) and `v=1`. Each PC browses for others and keeps a list of peers `{id, name, addresses, port}` without itself, removing peers that leave.
- **S5** PC → PC send.
  - On the Send screen the user picks a discovered PC (or types an address) and the files or a folder.
  - The first time, the user types that PC's PIN. The sender pairs through `/api/pair` and remembers the token for that peer.
  - Files go through the same chunk protocol (`/api/status`, `/api/chunk`) with per-file progress.
  - If the connection drops, the sender keeps retrying and resumes from the receiver's offset until the transfer finishes or the user cancels.
  - A 401 asks for the PIN again. A 403 (not accepted) or 507 (disk full) stops with a message.
- **S6** All new texts are in English and Spanish.
- **S7** The 5 GB check is simulated locally. Two receivers run on loopback; the receiver is stopped mid-transfer and started again, and the sender resumes. The file must arrive byte-identical. A real cable test needs the user's hardware.

## Tasks

| ID  | Specs          | Route                | Status | Commit                    |
| --- | -------------- | -------------------- | ------ | ------------------------- |
| T1  | S2, S3         | delegated (writer A) | done   | 70f7ac6                   |
| T2  | S5             | delegated (writer B) | done   | 36e4f06                   |
| T3  | S4             | delegated (writer C) | done   | 40c88e7                   |
| T4  | S2, S4, S5, S6 | delegated (writer D) | done   | fc6d576, 9d919f9, 9384fb6 |
| T5  | S7             | inline + verifier    | done   | 35a4cd8, 458048d          |

T1 = server outbox and phone downloads. T2 = `zarpa-client` sender crate. T3 = `zarpa-discovery` crate. T4 = desktop commands, persistence and the Send screen. T5 = large-file resume test, verification and review.

## Log

- **L1** (2026-12-13) User: "Sigue con la fase 5"
- **L2** Route: T1, T2 and T3 are independent units with disjoint files, each several minutes of work, so they get parallel writers (Writer trigger a). The parent owns git, the workspace manifests and Cargo.lock; dependencies were added up front.
- **L3** Risk: item 2 (a new download route serving local files behind the token guard, and peer tokens stored on disk) and item 5 (new dependencies `reqwest`, `mdns-sd`). It gets an independent verifier and a review.
- **L4** T1, T2 and T3 are done.
  - T1 (outbox): RED observed, then 11 outbox tests pass.
  - T2 (sender): written code-first. A mutation check stood in for RED: making transient errors fatal fails the resume and give-up tests. 16 tests pass.
  - T3 (discovery): written code-first, with 8 unit tests. The ignored two-peer multicast test passed locally in 2 s.
  - Parent re-ran each crate's tests and clippy before committing.
  - Known gaps:
    - Sender progress is confirmed per 8 MiB chunk, not mid-chunk.
    - Windows Firewall may prompt for mDNS (UDP 5353).
    - The phone page downloads section was not checked in a browser.
- **L5** T4 delegated to one writer because of the parent-context backstop. The parent added the desktop dependencies (zarpa-client, zarpa-discovery, tokio-util).
- **L6** S7 check: `ZARPA_LARGE_MB=5120 cargo test -p zarpa-client --test large -- --ignored --nocapture` passed.
  - A local TCP relay stood in for the cable and was cut after 2048 MiB, then reconnected 5 s later on the same port.
  - All 5120 MiB arrived byte-identical in 45 s (113 MiB/s, debug build), and progress never went back.
  - At 200 MiB the cable was cut after 80 MiB and the send also finished.
  - Not checked on real hardware: a USB/Ethernet cable between two PCs, and an iPhone.
- **L7** Independent verifier: no hard blockers. S2–S6 pass; S1 and S7 are covered by the simulated check in L6.
  - One security finding, fixed in the commit after 458048d. Tokens were filed under the mDNS peer id, which any host can announce, so a spoofing host could receive a paired PC's token.
  - Tokens are now keyed by the receiver's URL. A PC that changes address asks for its PIN again.
  - The backend now refuses typed addresses that could change the URL authority or path (`@`, `/`, `?`, `#`, spaces).
  - RED: compile failure on the new `is_valid`, and the old test asserted the unsafe behaviour. GREEN: 27 desktop tests pass.
  - Follow-ups (non-blocking):
    - a non-Zarpa host answering 200 retries until cancel;
    - no backoff when a status reply does not advance;
    - tokens are stored in plain text in `peers.json`;
    - the discovery id is not length-checked.
- **L8** Review `review-08a0b5e8f29e242a` (risk, resilience and reliability lenses) ran with the user's consent ("Revisar este cambio"). It was approved, acknowledged and burned.
  - 9 non-blocking warnings, for later work:
    - R1-001 `lib.rs:350-362`
    - R3-001 `send.rs:204-213`
    - R3-002 `send.rs:150-216`
    - R3-003 and R4-002 `zarpa-client/src/error.rs:53-61`
    - R3-004 `sender.rs:175-179`
    - R3-005 `web/index.html:480-487`
    - R4-001 `send.rs:195-200`
    - R4-003 `send.rs:175-178`
  - Next step: push and open the F5 PR on top of #5, when the user asks.
