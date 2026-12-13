# Brand

Status: **name approved: Zarpa**. Logo and palette are proposals.

## Name

**Zarpa** (Spanish): from _zarpar_, a ship leaving port with its cargo; _zarpa_ is also a claw that grabs. Your files grab, leave and arrive.

- Technical names: repo `zarpa`, crates `zarpa-core`, `zarpa-server`, `zarpa-discovery`.
- Checked on 2026-12-13: the `zarpa` crate is free on crates.io and no notable GitHub project uses the name.
- Rejected: Kargo (akuity/kargo, 3.8k stars, and the `kargo` crate is taken), Ferro (crate taken), Hurl (known HTTP tool).
- Not a trademark search: run one before any commercial release.

## Logo

`logo-mark.svg`: a heavy, tapered folder with a transfer arrow punched through it (negative space), on a carbon tile.

- Folder = files. Arrow cut-out = transfer. Cyan top edge = the "signal" (network/cable link).
- Built for 16 px: two flat shapes + one cut-out, no thin lines. Test at 16/32/48/256 for the `.ico`.

## Color system (dark-first)

| Token               | Hex       | Use                                |
| ------------------- | --------- | ---------------------------------- |
| `--c-bg`            | `#0B0D12` | App background (Carbon)            |
| `--c-surface`       | `#12151C` | Cards, panels                      |
| `--c-surface-2`     | `#1A1F29` | Hover / raised                     |
| `--c-border`        | `#262C38` | Dividers, scrollbar thumb          |
| `--c-text`          | `#E8ECF3` | Primary text                       |
| `--c-muted`         | `#8A93A6` | Secondary text                     |
| `--c-primary`       | `#FF5A1F` | Brand / main actions (Rust orange) |
| `--c-primary-hover` | `#FF7A3D` | Hover                              |
| `--c-signal`        | `#22D3EE` | Network, progress, links           |
| `--c-success`       | `#34D399` | Done                               |
| `--c-warning`       | `#FBBF24` | Retrying, paused                   |
| `--c-danger`        | `#F43F5E` | Errors, revoke                     |

Rules:

- Orange is for **action**, cyan is for **data in motion** (progress, connection state). Never swap them.
- Text on orange buttons is `--c-bg` (dark): about 6:1 contrast. White on orange is about 3:1 and fails WCAG AA for normal text.
- 60 / 30 / 10: carbon surfaces / text + borders / accents.
- Light theme: later, derived from the same tokens.

## Type

- UI: **Inter** (variable), tabular numbers for sizes and speeds (`font-variant-numeric: tabular-nums`).
- Wordmark / headings: **Space Grotesk** 700, uppercase, tight tracking.
- Mono (addresses, PIN): **JetBrains Mono**.
