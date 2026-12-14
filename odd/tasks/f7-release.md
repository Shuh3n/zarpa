# F7 — Release

Objective: ship Zarpa as a Windows app. It has a branded icon, an NSIS installer that opens the firewall, a portable `.exe`, auto-update, and GitHub Releases built from a tag.
Branch: `feat/f7-release` (on top of `feat/f6-phone-relay`) · Delivery: ask-on-risk, stacked PR after #7 · Runner: `cargo test --workspace`, `npm test` in `apps/desktop`.

## Specs

- **S1** Roadmap F7: "NSIS installer + portable `.exe`, app icon, firewall rule on install, auto-update, GitHub Releases". Done when: "Tagged `v1.0.0` downloadable from Releases".
- **S1b** User: "Haz la fase 7 y todo lo del exe".
- **S2** App icon. Every Tauri icon (`.ico`, `.icns`, PNGs) is generated from `design/brand/logo-mark.svg`.
- **S3** Installer (NSIS only).
  - It installs per machine. On install it adds an inbound Windows Firewall rule for the Zarpa program, for private networks only. On uninstall it removes the rule.
  - The installer and the app are named "Zarpa", and the version is 1.0.0 everywhere.
- **S4** Portable `.exe`. The release also carries the bare app executable as `Zarpa_<version>_x64_portable.exe`. It runs without installing, as long as WebView2 is present, which it is on Windows 10/11.
- **S5** Auto-update.
  - The app checks GitHub Releases (`latest.json`) at start-up and from Settings. When a newer signed version exists, it offers "Install and restart". English and Spanish.
  - Updates are verified with the updater public key.
- **S6** Release workflow. A `v*` tag builds on `windows-latest` and creates a draft release with:
  - the NSIS installer;
  - the updater artifacts, signed with the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`;
  - `latest.json`;
  - the portable exe.
- **S7** Local proof. `npm run tauri build` produces the NSIS installer and the release exe. The installer is not run here, because that changes the PC and needs admin.

## Tasks

| ID  | Specs      | Route                | Status  | Commit |
| --- | ---------- | -------------------- | ------- | ------ |
| T1  | S2         | inline               | pending |        |
| T2  | S3, S4, S6 | inline               | pending |        |
| T3  | S5         | delegated (writer F) | pending |        |
| T4  | S1, S7     | inline               | pending |        |

## Log

- **L1** (2026-12-13) User: "Haz la fase 7 y todo lo del exe".
- **L2** Route: T3 is a writer, running in parallel with T1 and T2. Their edit surfaces are disjoint; the parent owns `tauri.conf.json`, the workflows and the version bumps.
- **L3** Risk: item 5 (installer, release CI, new dependencies) and item 2 (update signing key). Publishing a release and creating the signing key need the user's explicit OK.
