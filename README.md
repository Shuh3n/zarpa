<p align="center">
  <img src="design/brand/logo-mark.svg" width="120" alt="Zarpa logo">
</p>

<h1 align="center">Zarpa</h1>

<p align="center">
  Send files between your PC, iPhone and Android over a cable or your local network.<br>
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

Rust ([Tauri 2](https://tauri.app) + [axum](https://github.com/tokio-rs/axum)) with a React + TypeScript UI. Ships as a single Windows `.exe`.

## Docs

- [Roadmap](docs/ROADMAP.md): architecture, API, UI rules and phases.
- [Brand](design/brand/BRAND.md): name, logo and color system.

## License

[MIT](LICENSE)
