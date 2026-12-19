import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";

/** Mirrors `zarpa_server::Sender`: the paired device sending a file. */
export interface Sender {
  id: string;
  name: string;
}

/** Mirrors `zarpa_server::TransferEvent`. `from` is missing when no PIN is required. */
export type TransferEvent =
  | { type: "progress"; name: string; size: number; received: number; from?: Sender }
  | { type: "completed"; name: string; size: number; path: string; from?: Sender }
  | { type: "paused"; name: string; size: number; from?: Sender }
  | { type: "cancelled"; name: string; size: number; from?: Sender };

export interface Transfer {
  key: string;
  name: string;
  size: number;
  received: number;
  status: "active" | "done" | "cancelled";
  /** Where it was saved, once done. */
  path?: string;
  /** Who is sending it. */
  from?: Sender;
  /** When the last event for it arrived (ms since epoch). */
  updatedAt: number;
  /** The sender paused it; the next bytes clear this. */
  paused?: boolean;
}

/** What the PC shows about the connection behind a transfer. */
export type ConnectionState =
  "receiving" | "paused" | "noSignal" | "disconnected" | "cancelled" | "done";

/** No bytes for this long while the phone page is open counts as no signal. */
export const STALL_MS = 10_000;

/** Pure: the state of `transfer` at `now`, given the ids of the devices with the page open. */
export function connectionState(
  transfer: Transfer,
  online: ReadonlySet<string>,
  now: number,
): ConnectionState {
  if (transfer.status === "done") return "done";
  if (transfer.status === "cancelled") return "cancelled";
  // Paused first: a phone that pauses because its page was left is also gone.
  if (transfer.paused) return "paused";
  if (transfer.from && !online.has(transfer.from.id)) return "disconnected";
  return now - transfer.updatedAt > STALL_MS ? "noSignal" : "receiving";
}

/** Pure: the list with the unfinished transfers matching `match` marked cancelled. */
export function markCancelled(list: Transfer[], match: (t: Transfer) => boolean): Transfer[] {
  return list.map((t) => (t.status === "active" && match(t) ? { ...t, status: "cancelled" } : t));
}

/** Older transfers drop off the Receive screen; the History keeps them. */
const VISIBLE = 50;

/** Pure: the transfer list after `event`. New transfers go on top; others keep their place. */
export function applyTransferEvent(
  list: Transfer[],
  event: TransferEvent,
  now: number = Date.now(),
): Transfer[] {
  const key = `${event.name}:${event.size}`;
  const found = list.find((t) => t.key === key);
  // A finished file that starts arriving again is a new upload of the same file.
  // A cancelled file that starts arriving again was sent again.
  const restarted =
    (found?.status === "done" || found?.status === "cancelled") &&
    event.type === "progress" &&
    event.received < event.size;
  const current = restarted ? undefined : found;
  const from = event.from ?? current?.from;
  const common = {
    key,
    name: event.name,
    size: event.size,
    ...(from ? { from } : {}),
    updatedAt: now,
  };
  let next: Transfer;
  if (event.type === "progress") {
    next = {
      ...common,
      // Events can arrive slightly out of order: progress only moves forward.
      received: Math.max(event.received, current?.received ?? 0),
      status: current?.status ?? "active",
      ...(current?.path ? { path: current.path } : {}),
    };
  } else if (event.type === "paused") {
    next = {
      ...common,
      received: current?.received ?? 0,
      status: current?.status ?? "active",
      paused: true,
    };
  } else if (event.type === "completed") {
    next = { ...common, received: event.size, status: "done", path: event.path };
  } else {
    next = { ...common, received: current?.received ?? 0, status: "cancelled" };
  }
  if (found) return list.map((t) => (t.key === key ? next : t));
  return [next, ...list].slice(0, VISIBLE);
}

/** Pure: the list without finished or cancelled transfers. */
export function withoutFinished(list: Transfer[]): Transfer[] {
  return list.filter((t) => t.status === "active");
}

/** Live transfers from the "transfer" Tauri event. `onEvent` runs for every event. */
export function useTransfers(onEvent?: (event: TransferEvent) => void): {
  transfers: Transfer[];
  clearFinished: () => void;
  cancel: (transfer: Transfer) => void;
  disconnect: (device: Sender) => void;
} {
  const [transfers, setTransfers] = useState<Transfer[]>([]);

  useEffect(() => {
    const unlisten = listen<TransferEvent>("transfer", ({ payload }) => {
      setTransfers((list) => applyTransferEvent(list, payload));
      onEvent?.(payload);
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [onEvent]);

  const clearFinished = useCallback(() => setTransfers(withoutFinished), []);

  const cancel = useCallback((transfer: Transfer) => {
    setTransfers((list) => markCancelled(list, (t) => t.key === transfer.key));
    void invoke("cancel_transfer", {
      name: transfer.name,
      size: transfer.size,
      from: transfer.from?.id ?? null,
    }).catch((err: unknown) => console.warn("cancel_transfer failed", err));
  }, []);

  const disconnect = useCallback((device: Sender) => {
    setTransfers((list) => markCancelled(list, (t) => t.from?.id === device.id));
    void invoke("disconnect_device", { id: device.id }).catch((err: unknown) =>
      console.warn("disconnect_device failed", err),
    );
  }, []);

  return { transfers, clearFinished, cancel, disconnect };
}

/** Ids of the paired devices that have the Zarpa page open. Kept in step with the server. */
export function useOnlineDevices(): ReadonlySet<string> {
  const [online, setOnline] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const reload = () => {
      invoke<string[]>("online_devices")
        .then((ids) => setOnline(new Set(ids)))
        .catch((err: unknown) => console.warn("online_devices failed", err));
    };
    reload();
    const unlisten = listen("presence", reload);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  return online;
}

/** The current time, refreshed every `everyMs` while `active`. */
export function useNow(active: boolean, everyMs = 2000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // A stale start only reads as "still receiving" until the first tick.
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}
