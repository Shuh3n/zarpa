# Zarpa roadmap: Local Drop → Rust desktop app (.exe)

Status: **F0 (repo and scaffold) in progress.**

## 1. Starting point (what `local-drop.zip` does today)

- `drop.py` (256 lines): a Python `ThreadingHTTPServer` on `0.0.0.0:8000`.
- Serves one HTML page; the sender (iPhone Safari / another PC's browser) uploads in **8 MB chunks** via `PUT /chunk?name&size&offset`.
- `GET /status?name&size` returns the resume offset → interrupted uploads continue where they stopped; finished files are skipped.
- Writes `<name>.<size>.part`, renames on completion. `safe_name()` blocks path traversal and keeps folder structure.
- iPhone over USB works through Personal Hotspot (`172.20.10.x` interface).
- Gaps: needs Python installed, receive-only (no PC → phone), **no authentication** (anyone on the LAN can write to the folder), no UI on the receiving PC beyond a console.

## 2. Target

One Windows `.exe` (installer + portable) written in Rust that:

1. Receives files from any device with a browser (iPhone, Android, PC) over Wi-Fi, LAN cable, or USB tethering.
2. Sends files from the PC to phones/PCs (download page) and PC ↔ PC between two instances.
3. Has a polished desktop UI with motion rules (section 5).
4. Keeps the resumable chunk protocol (proven, works on Safari).

macOS is also a target (universal `.dmg`): a Mac is just another computer, with the same protocol.

## 3. Stack decision

| Layer           | Choice                                                                          | Why                                                                                                          |
| --------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Desktop shell   | **Tauri 2**                                                                     | Rust backend, small `.exe` (~10 MB), uses WebView2 (preinstalled on Windows 11), builds NSIS/MSI installers. |
| Transfer server | **axum + tokio**                                                                | Async, streams chunks to disk without buffering whole files. Runs inside the Tauri process.                  |
| Desktop UI      | **React + TypeScript + Vite**                                                   | Matches container/presentational + atomic design.                                                            |
| Motion          | **Motion (framer-motion)**                                                      | `AnimatePresence` for modal/page exit animations, `layout` for smooth card expand/collapse.                  |
| Phone UI        | Same design tokens, lightweight page served by axum, embedded with `rust-embed` | Phones install nothing.                                                                                      |
| Discovery       | `mdns-sd`                                                                       | PC ↔ PC finds peers automatically.                                                                           |
| QR              | `qrcode` crate                                                                  | Scan to open the address on the phone.                                                                       |

Rejected: **egui/iced** (pure Rust UI) — smaller, but custom scrollbars, exit animations and layout animations are much more work; the UI rules in section 5 favor a web view.

## 4. Architecture (hexagonal)

```
files-sender/
├─ crates/
│  ├─ core/            # domain: Transfer, Chunk, Peer, SafePath, resume logic (no I/O frameworks)
│  ├─ server/          # adapter: axum HTTP API + embedded phone web client
│  └─ discovery/       # adapter: mDNS announce/browse
├─ apps/
│  ├─ desktop/         # Tauri 2 app (src-tauri = composition root)
│  │  └─ ui/           # React: atoms/ molecules/ organisms/ screens/ (containers vs presentational)
│  └─ mobile-web/      # phone page (Vite build → embedded into server)
├─ design/             # tokens.css, motion tokens, brand assets
├─ docs/
└─ .github/workflows/  # CI: test + build .exe on tags → GitHub Release
```

### HTTP API (v1, compatible with today's protocol + auth)

| Method | Path                          | Purpose                                                      |
| ------ | ----------------------------- | ------------------------------------------------------------ |
| GET    | `/`                           | Phone web client                                             |
| POST   | `/api/pair`                   | Exchange the 6-digit PIN shown on the PC for a session token |
| GET    | `/api/status?name&size`       | Resume offset                                                |
| PUT    | `/api/chunk?name&size&offset` | Upload a chunk (streamed to `.part`)                         |
| GET    | `/api/outbox`                 | Files the PC is offering (PC → phone)                        |
| GET    | `/api/outbox/:id`             | Download with `Range` support (resumable)                    |
| GET    | `/api/events`                 | SSE: live progress for the desktop UI                        |

## 5. UI rules (non-negotiable)

Defined once as tokens in `design/tokens.css` and `design/motion.ts`; components never hardcode durations.

| Rule                                | Implementation                                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Styled scrollbar, never the default | Thin 8px track, rounded thumb `--c-border` → `--c-primary` on hover, `scrollbar-gutter: stable`; WebKit + `scrollbar-color` for Firefox-based. |
| Modals animate open **and** close   | `AnimatePresence`: backdrop fade 200 ms + panel scale 0.96→1 / translateY 8px, exit reversed. Focus trap, `Esc` closes.                        |
| Cards expand/collapse smoothly      | Motion `layout` + height auto animation 260 ms, content fades in after height settles.                                                         |
| Button hovers animate               | `transition: background-color, transform, box-shadow` 150 ms; press = scale 0.97.                                                              |
| Screen/page transitions             | Route-level `AnimatePresence mode="wait"`: fade + 12px slide, 220 ms.                                                                          |
| Progress bars                       | Width animates with spring; never jumps.                                                                                                       |
| Accessibility                       | All motion respects `prefers-reduced-motion` (durations → 0, keep opacity only). Visible focus rings.                                          |

Motion tokens:

```
--dur-fast: 150ms   (hover, press)
--dur-base: 220ms   (page, toast)
--dur-slow: 320ms   (modal, card expand)
--ease-out: cubic-bezier(0.22, 1, 0.36, 1)
--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)
```

## 6. Screens

**Desktop**

1. **Receive (home)** — big QR + addresses grouped by link type (Wi-Fi / Cable / USB iPhone / USB Android), PIN, live incoming transfers.
2. **Send** — drop zone, pick target (phone via QR/download page, or discovered PC), outgoing progress.
3. **Devices** — paired devices, revoke, discovered PCs.
4. **History** — received/sent list, open file / open folder.
5. **Settings** — destination folder, port, require PIN, auto-accept, theme, start with Windows.
6. **Modals** — pair request, conflict (file exists), firewall help, about.

**Phone (browser)**

1. PIN entry → 2. Upload (files / folder, per-file progress) → 3. Downloads offered by the PC.

## 7. Phases (route map)

Each phase ends with something runnable and its tests.

| Phase                  | Deliverable                                                                                                                                                       | Done when                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **F0 — Repo**          | git + GitHub repo, Cargo workspace, Tauri 2 scaffold, ESLint/Prettier, `rustfmt`/`clippy`, CI (test on PR, build `.exe` on tag), README, MIT license              | CI green on an empty app                                                                                           |
| **F1 — Core port**     | `core` + `server`: chunked upload, resume, `.part` rename, `SafePath` (port of `safe_name`)                                                                       | Rust tests cover resume, traversal (`../`, `C:\`, `:` and reserved names), finished-file skip; iPhone upload works |
| **F2 — Design system** | tokens, scrollbar, Button/Card/Modal/Toast/ProgressBar atoms with the section 5 motion                                                                            | Storybook-like gallery page shows every animated state                                                             |
| **F3 — Desktop UI**    | Receive, History, Settings screens wired via Tauri commands + SSE                                                                                                 | Receive a folder from iPhone over USB with live progress                                                           |
| **F4 — Security**      | PIN pairing, session tokens, optional "accept incoming?" modal, upload size/disk checks                                                                           | Unpaired client gets 401; tests for it                                                                             |
| **F5 — Send**          | Outbox + `Range` downloads (PC → phone), mDNS + PC ↔ PC send                                                                                                      | Send 5 GB PC → PC over cable, resume after unplugging                                                              |
| **F6 — Phone ↔ phone** | PC as automatic relay: files a phone sends can be offered to the other paired phones; the phone page gets "Send to another device" and shows files waiting for it | Phone A sends a file to phone B through the PC without touching the PC; B downloads it with resume                 |
| **F7 — Release**       | NSIS installer + portable `.exe`, app icon, firewall rule on install, auto-update, GitHub Releases                                                                | Tagged `v1.0.0` downloadable from Releases                                                                         |

## 8. Risks

- **Windows Firewall** blocks the server port: installer adds an inbound rule for Private networks; the app shows a help modal if no device connects.
- **iOS Safari** stops uploads in background: keep the "keep Safari in front" hint; resume covers the rest.
- **Code signing**: unsigned `.exe` triggers SmartScreen. Needs a certificate before public release (cost decision for later).
