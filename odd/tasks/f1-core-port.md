# F1 — Core port (drop.py → Rust)

Objective: port the resumable chunked upload server of `drop.py` to `zarpa-core` + `zarpa-server`, start it from the desktop app, and receive files from a phone.
Branch: `feat/f1-core-port` · Delivery: ask-on-risk · Runner: `cargo test --workspace`, `npm run lint`, `npm run typecheck`.

## Specs

- **S1** Safe paths (port of `safe_name`): client paths like `Trip/day 1/clip.mov` keep their folders; `\` and `/` both split; characters `<>:"|?*` and control characters are removed; parts are trimmed and trailing dots dropped; `.`, `..` and empty parts are dropped; an empty result becomes `file`; the result never escapes the destination folder. Added: Windows reserved names (`CON`, `NUL`, `COM1`…) get a `_` prefix (roadmap F1: "traversal (`../`, `C:\`, `:` and reserved names)").
- **S2** Resume: `GET /api/status?name&size` returns the bytes already on disk: the full size if the finished file exists with that size, else the length of `<name>.<size>.part`, else 0. Response `{"offset": n, "complete": bool}`.
- **S3** Chunk upload: `PUT /api/chunk?name&size&offset` appends the body to `<name>.<size>.part` only when `offset` equals the current offset and the file is not complete; otherwise nothing is written and the current progress is returned (HTTP 409). A chunk may not go past `size` (HTTP 413). Body limit 16 MiB.
- **S4** Finish: when the part reaches `size`, it is renamed to the final name. Assumption: if a different file with that name already exists, the new one is saved as `name (1).ext` instead of overwriting it (the Python version overwrote it).
- **S5** Empty files (size 0) are created on disk. Assumption: the Python version skipped them silently.
- **S6** One upload at a time per file: two concurrent PUTs for the same file never interleave bytes.
- **S7** The phone page (port of the `drop.py` page: choose files, choose folder, drag & drop, per-file progress, retry for 15 minutes) is served at `/` and uses `/api/status` and `/api/chunk`.
- **S8** The desktop app starts the server on port 8000, saves to `Downloads\Zarpa`, and shows the addresses to open (marking `172.20.10.x` as iPhone USB).

## Tasks

| ID  | Specs                           | Route  | Status | Commit        |
| --- | ------------------------------- | ------ | ------ | ------------- |
| T1  | S1, S2, S3, S4, S5 (pure logic) | inline | done   | e9f368f       |
| T2  | S2–S6 (axum adapter)            | inline | done   | 80718f7       |
| T3  | S7                              | inline | done   | 70c6d98       |
| T4  | S8                              | inline | done   | (this commit) |

## Log

- **L1** (2026-12-13) User: "Avanza con la fase 1". Roadmap F1: "`core` + `server`: chunked upload, resume, `.part` rename, `SafePath` (port of `safe_name`)" — done when "Rust tests cover resume, traversal (`../`, `C:\`, `:` and reserved names), finished-file skip; iPhone upload works".
- **L2** Route: all inline (one writer, units depend on each other). Engram mirror pending: project name is ambiguous (`files-sender` vs `zarpa`).
- **L3** RED observed for T1 (26 failing stubs) and T2 (14 failing). GREEN: 26 core + 15 server + 1 desktop tests. Windows needs write mode (not append) for `set_len` rollback.
- **L4** End-to-end: 12 MB file uploaded in two chunks to the running app on port 8000, saved to `Downloads\Zarpa`, byte-identical. Phone page renders. Not yet tested from a real iPhone (needs the user).
- **L5** Known limit: if a different file already took the name, a re-sent copy is uploaded again as `name (2).ext` (status only checks the original name).
- **L6** Independent verifier: S4 FAIL — same name with different sizes finalized at once lost a file (191/200 runs). Also: lock map entries removed while others waited, cancellable writes, part-shaped client names (`x.3.part`) confused with uploads in progress, 300-char names returned 500, `CONIN$`/`COM¹` not prefixed, no idle timeout.
- **L7** One correction batch: global finalize lock with check+rename as one step; per-upload lock released via `Drop` and removed only when nobody waits; chunk work in its own task (not cancelled by disconnects); 60 s idle timeout; `transfer::upload_path` shortens names to 200 UTF-16 units (keeping the extension) and adds `_` to part-shaped names; more reserved names; the page treats 400 as fatal. Regression tests added for each (RED observed: 5 core, 3 server). GREEN: 31 core + 18 server + 1 desktop.
