import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "upToDate" }
  | { kind: "available"; version: string; notes?: string }
  | { kind: "downloading"; percent: number }
  | { kind: "error"; message: string };

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Container logic for auto-update. A silent check that fails (offline, or no updater
 * configured in dev) goes back to idle instead of showing an error.
 */
export function useUpdater() {
  const [state, setState] = useState<UpdateState>({ kind: "idle" });
  const [version, setVersion] = useState<string | null>(null);
  const pending = useRef<Update | null>(null);

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch((err: unknown) => console.warn("getVersion failed", err));
  }, []);

  const checkForUpdate = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    setState({ kind: "checking" });
    try {
      const update = await check();
      pending.current = update;
      setState(
        update
          ? { kind: "available", version: update.version, notes: update.body }
          : { kind: "upToDate" },
      );
    } catch (err) {
      setState(silent ? { kind: "idle" } : { kind: "error", message: messageOf(err) });
    }
  }, []);

  const install = useCallback(async () => {
    const update = pending.current;
    if (!update) return;
    let total = 0;
    let received = 0;
    setState({ kind: "downloading", percent: 0 });
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        if (event.event === "Progress") received += event.data.chunkLength;
        const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
        setState({ kind: "downloading", percent });
      });
      await relaunch();
    } catch (err) {
      setState({ kind: "error", message: messageOf(err) });
    }
  }, []);

  return { state, version, check: checkForUpdate, install };
}
