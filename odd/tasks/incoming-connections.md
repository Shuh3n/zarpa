# Incoming connections: status, cancel and disconnect

Objective: the PC shows who is sending each incoming file, the state of that connection, and can cancel it or disconnect the device.
Branch: `feat/incoming-connections`. Delivery: ask-on-risk. Runners: `cargo test`, `npx vitest run` (apps/desktop).

## Specs

- S1: "Preguntar antes de recibir" is on by default.
- S2: Each incoming row shows which phone is sending ("que muestre qué celular es, que muestre, puede ver el nombre").
- S3: Each incoming row shows the connection state ("si sigue conectado, si se desconectó, si está pendiente"): pending approval, receiving, no signal, disconnected, cancelled, done.
- S4: The PC can cancel an incoming transfer and disconnect the device ("que él pueda desconectar o cancelar esa conexión"). Cancel stops that upload, removes its `.part`, and the phone shows the PC cancelled it. Disconnect revokes the device and cancels its uploads; the phone returns to the PIN form.
- S5: The phone detects an upload that stopped advancing and resumes from where it stopped, instead of waiting forever.

## Tasks

- T1 S1 inline: default on. Commit 7ea4e4c.
- T2 S2-S4 inline: server presence (`/api/presence` SSE), sender on transfer events, cancel and disconnect. Done: d064574, clippy follow-up.
- T3 S2-S4 inline: desktop commands, event forwarding and incoming rows. Done: beb8411.
- T4 S4-S5 inline: phone page presence, cancelled handling, stall detection and resume. Done: last commit.

## Log

- L1 (2026-12-19): "agrega la opción que, por ejemplo, dicen incoming, entonces que el PC pueda cancelar como un incoming, o sea, que algo que ya está vinculado, como por ejemplo cuando está recibiendo, si ya está pidiendo con un celular, que muestre qué celular es, que muestre, puede ver el nombre, si sigue conectado, si se desconectó, si está pendiente, así que, o sea, cómo era el estado de esa conexión, y que él pueda desconectar o cancelar esa conexión"
- L2: Design accepted by the user ("Sí, impleméntalo"): SSE presence, per-row states, Cancel and Disconnect buttons, phone stall resume included.
- L3: Verification: `cargo test --workspace` green, `cargo clippy --workspace --all-targets -- -D warnings` clean, `npx vitest run` 159 + new tests green, `tsc` and `eslint` clean. Not checked on a real phone. Known gap: cancelling an upload whose phone is already gone leaves its `.part` until that phone sends again.
