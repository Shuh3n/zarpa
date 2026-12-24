<p align="center">
  <img src="design/brand/logo-mark.svg" width="120" alt="Zarpa logo">
</p>

<h1 align="center">Zarpa</h1>

<p align="center">
  Send files between your PC, Mac, iPhone and Android over a cable or your local network.<br>
  No internet, no accounts, nothing to install on the phone.
</p>

---

> **Status: planning.** Nothing is runnable yet. See the [roadmap](docs/ROADMAP.md).

## What it will do

- **Phone → PC:** open the address (or scan the QR) in Safari/Chrome and upload files or whole folders.
- **PC → phone:** offer files from the PC and download them from the phone's browser.
- **PC ↔ PC:** two Zarpa instances find each other on the network automatically.
- **Resumable:** transfers go in 8 MB chunks and continue where they stopped if the link drops.
- **Fast links:** Wi-Fi, LAN cable, or USB (iPhone Personal Hotspot / Android USB tethering).
- **Paired:** devices need a 6-digit PIN shown on the PC before they can send anything.

## Stack

Rust ([Tauri 2](https://tauri.app) + [axum](https://github.com/tokio-rs/axum)) with a React + TypeScript UI. Ships as a Windows `.exe` and a universal macOS `.dmg`.

## Install on a Mac

1. Download `Zarpa_<version>_universal.dmg` from the release (Apple Silicon and Intel, macOS 12 or later).
2. Open it and drag Zarpa to Applications.
3. Open Zarpa. The first time, macOS blocks it: go to System Settings → Privacy & Security → Open Anyway.
4. Allow Local Network access when macOS asks, so Zarpa can find other computers and your phone can connect.

## Development

Requirements: [Rust](https://rustup.rs) (stable), Node.js 22+, and on Windows the Visual Studio C++ Build Tools, or on a Mac the Xcode Command Line Tools (`xcode-select --install`).

```sh
npm install        # frontend dependencies (npm workspaces)
npm run dev        # run the desktop app with hot reload
npm run lint       # ESLint
npm run typecheck  # TypeScript
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Layout:

```
crates/zarpa-core        domain logic (no I/O frameworks)
crates/zarpa-server      HTTP adapter (axum)
crates/zarpa-discovery   mDNS adapter
apps/desktop             Tauri 2 app (React UI in src/, Rust in src-tauri/)
design/                  tokens and brand assets
```

Releases: pushing a `v*` tag builds the Windows installers and the universal macOS `.dmg` and attaches them to a draft GitHub Release.

## Docs

- [Roadmap](docs/ROADMAP.md): architecture, API, UI rules and phases.
- [Brand](design/brand/BRAND.md): name, logo and color system.

## License

[MIT](LICENSE)
