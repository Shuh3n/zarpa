import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

export type AddressKind = "iphoneUsb" | "network";

export interface Address {
  ip: string;
  url: string;
  kind: AddressKind;
}

export interface ServerInfo {
  port: number;
  dest: string;
  error: string | null;
  addresses: Address[];
}

/** Addresses change when a cable or hotspot is plugged in, so they are polled. */
const POLL_MS = 3000;

export function useServerInfo(): ServerInfo | null {
  const [info, setInfo] = useState<ServerInfo | null>(null);

  useEffect(() => {
    let active = true;
    const load = () =>
      invoke<ServerInfo>("server_info")
        .then((next) => {
          if (active) setInfo(next);
        })
        // Keep the last known state; the next poll tries again.
        .catch((err: unknown) => console.warn("server_info failed", err));
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return info;
}
