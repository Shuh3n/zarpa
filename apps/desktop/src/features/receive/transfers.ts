import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

/** Mirrors `zarpa_server::TransferEvent`. */
export type TransferEvent =
  | { type: "progress"; name: string; size: number; received: number }
  | { type: "completed"; name: string; size: number; path: string };

export interface Transfer {
  key: string;
  name: string;
  size: number;
  received: number;
  status: "active" | "done";
  /** Where it was saved, once done. */
  path?: string;
}

/** Older transfers drop off the Receive screen; the History keeps them. */
const VISIBLE = 50;

/** Pure: the transfer list after `event`. New transfers go on top; others keep their place. */
export function applyTransferEvent(list: Transfer[], event: TransferEvent): Transfer[] {
  const key = `${event.name}:${event.size}`;
  const found = list.find((t) => t.key === key);
  // A finished file that starts arriving again is a new upload of the same file.
  const restarted =
    found?.status === "done" && event.type === "progress" && event.received < event.size;
  const current = restarted ? undefined : found;
  const next: Transfer =
    event.type === "progress"
      ? {
          key,
          name: event.name,
          size: event.size,
          // Events can arrive slightly out of order: progress only moves forward.
          received: Math.max(event.received, current?.received ?? 0),
          status: current?.status ?? "active",
          ...(current?.path ? { path: current.path } : {}),
        }
      : {
          key,
          name: event.name,
          size: event.size,
          received: event.size,
          status: "done",
          path: event.path,
        };
  if (found) return list.map((t) => (t.key === key ? next : t));
  return [next, ...list].slice(0, VISIBLE);
}

/** Live transfers from the "transfer" Tauri event. `onEvent` runs for every event. */
export function useTransfers(onEvent?: (event: TransferEvent) => void): Transfer[] {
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

  return transfers;
}
