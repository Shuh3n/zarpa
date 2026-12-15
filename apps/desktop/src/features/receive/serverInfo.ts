import { invoke } from "@tauri-apps/api/core";
import type { AppError } from "../../i18n/errors";
import { useCallback, useEffect, useState } from "react";

export type AddressKind = "iphoneUsb" | "androidUsb" | "iphoneWifi" | "network";

export interface Address {
  ip: string;
  url: string;
  kind: AddressKind;
}

export interface ServerInfo {
  port: number;
  dest: string;
  error: AppError | null;
  addresses: Address[];
}

/** Addresses change when a cable or hotspot is plugged in, so they are polled. */
const POLL_MS = 3000;

export function useServerInfo(): { info: ServerInfo | null; refresh: () => void } {
  const [info, setInfo] = useState<ServerInfo | null>(null);

  const refresh = useCallback(() => {
    invoke<ServerInfo>("server_info")
      .then(setInfo)
      // Keep the last known state; the next poll tries again.
      .catch((err: unknown) => console.warn("server_info failed", err));
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { info, refresh };
}
