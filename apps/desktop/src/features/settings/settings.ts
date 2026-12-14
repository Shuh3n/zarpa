import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";

/** Mirrors the desktop `settings::Settings`. */
export interface Settings {
  dest: string;
  port: number;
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
