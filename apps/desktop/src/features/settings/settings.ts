import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";

/** Mirrors the desktop `settings::Settings`. */
export interface Settings {
  dest: string;
  port: number;
  requirePin: boolean;
  askBeforeReceiving: boolean;
}

/** Mirrors the desktop `DeviceInfo`: a paired device, never its token. */
export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: number;
  /** Sends without "ask before receiving" asking each time. */
  trusted: boolean;
}

interface AccessInfo {
  requirePin: boolean;
  /** Whether this PC accepts files right now. */
  receiving: boolean;
  pin: string;
  devices: PairedDevice[];
}

/**
 * PIN, receiving state and paired devices, refreshed whenever they change.
 * `pinIssuedAt` is when this window first saw the current PIN (ms since epoch).
 */
export function useAccess() {
  const [access, setAccess] = useState<AccessInfo | null>(null);
  const [pinIssuedAt, setPinIssuedAt] = useState<number | null>(null);
  const lastPin = useRef<string | null>(null);

  const refresh = useCallback(() => {
    invoke<AccessInfo>("access_info")
      .then((info) => {
        if (info.pin !== lastPin.current) {
          lastPin.current = info.pin;
          setPinIssuedAt(Date.now());
        }
        setAccess(info);
      })
      .catch((err: unknown) => console.warn("access_info failed", err));
  }, []);

  useEffect(() => {
    refresh();
    const unlisten = listen("access-changed", refresh);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [refresh]);

  const renewPin = useCallback(() => {
    void invoke("renew_pin").catch((err: unknown) => console.warn("renew_pin failed", err));
  }, []);

  const revoke = useCallback(async (id: string) => {
    await invoke("revoke_device", { id });
  }, []);

  const setTrusted = useCallback(async (id: string, trusted: boolean) => {
    await invoke("set_device_trusted", { id, trusted });
  }, []);

  const rename = useCallback(async (id: string, name: string) => {
    await invoke("rename_device", { id, name });
  }, []);

  /** Turns receiving on or off. The access-changed event refreshes `access`. */
  const setReceiving = useCallback(async (on: boolean) => {
    await invoke("set_receiving", { on });
  }, []);

  return { access, pinIssuedAt, renewPin, revoke, setTrusted, rename, setReceiving };
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    invoke<Settings>("get_settings")
      .then(setSettings)
      .catch((err: unknown) => console.warn("get_settings failed", err));
  }, []);

  /** Rejects with a message for the user when the server cannot start with `next`. */
  const save = useCallback(async (next: Settings) => {
    setSettings(await invoke<Settings>("save_settings", { next }));
  }, []);

  return { settings, save };
}

/** The folder the user picked, or null if they cancelled. */
export async function pickFolder(current: string): Promise<string | null> {
  const picked = await open({ directory: true, defaultPath: current });
  return typeof picked === "string" ? picked : null;
}
