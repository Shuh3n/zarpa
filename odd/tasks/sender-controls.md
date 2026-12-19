# Sender controls: size preview, pause, resume, cancel, auto-pause

Objective: whoever sends (phone page or PC) sees sizes before sending and can pause, resume or cancel; the phone pauses on its own when the page is left and keeps the screen on while sending.
Branch: `feat/sender-controls` (on top of `fix/ios-upload-hang`). Delivery: ask-on-risk. Runners: `cargo test`, `npx vitest run` (apps/desktop).

## Specs

- S1: "Agrega para poder ver el peso de un archivo antes de darle a enviar desde el celular/pc". Picked files are listed with each size and the total; nothing is sent until Send.
- S2: "desde el celular o pc que envía también poder pausar/cancelar un envío". Phone: per file. PC: per send job. Resume continues from what the receiver already has.
- S3: "si me salgo, minimizo la página un momentico, que se pause ... y cuando yo vuelva a entrar a la página, pues que siga cargando y poder ver bien el progreso donde voy". Leaving the page pauses; coming back resumes and shows where it is.
- S4: "que la página obligue el celular a mantener encendido para que no se vaya a pausar esto". Screen wake lock while sending and visible.
- S5: If the page is lost, coming back shows what was interrupted and how far it got; picking the file again continues from there.
- Not possible from a web page on iPhone (told the user, accepted): background uploads, Dynamic Island / Live Activities, progress notifications.

## Tasks

- [x] T1 S2 inline: server `DELETE /api/upload` (sender withdraws its own unfinished upload) and `POST /api/upload/pause` (PC shows "Paused"), owner-checked. Commit d10dbb8.
- [x] T2 S1-S5 inline: phone page staging list, per-file pause/resume/cancel, auto-pause on leaving, wake lock, interrupted list. Checked in the browser against the probe server.
- [x] T3 S2 inline: client `notify_paused`/`withdraw`, desktop pause/resume/cancel of send jobs, `measure_paths`.
- [x] T4 S1-S2 inline: PC size preview before Send, pause/resume buttons; receiving PC shows "Paused by the sender".

## Log

- L1 (2026-12-19): user request, verbatim in the session: size before sending, sender pause/cancel, auto-pause when leaving, background or Dynamic Island if possible, keep the phone awake.
- L2: Design accepted ("Sí, impleméntalo"): preview list, pause/resume/cancel, auto-pause on leaving, wake lock, interrupted list; background/Dynamic Island/notifications out of reach for a web page.
- L3: Checks: cargo test --workspace and clippy -D warnings clean; vitest 172 passed; tsc, eslint, prettier clean. Browser run of the phone page: staged list with sizes and remove; pause keeps 8 MB on the PC, resume finishes; hidden page pauses and visible page resumes; cancel deletes the `.part` (status offset 8 MB -> 0); interrupted list shown after reload. Fixed during the run: a chunk read while pausing was still sent.
- L4: Not verified on a real iPhone yet (wake lock, leaving the page, lock screen).
- L5: User checked on iPhone: "Funciona bien".
