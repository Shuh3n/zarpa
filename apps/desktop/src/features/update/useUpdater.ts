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
  | { kind: "error"; step: "check" | "install"; message: string };

/** An update that can be installed. */
export interface OfferedUpdate {
  version: string;
  notes?: string;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Container logic for auto-update. A silent check that fails (offline, or no updater
 * configured in dev) goes back to idle instead of showing an error.
 *
 * `offered` outlives the state: it stays while re-checking, downloading and after a failure, so
 * the user can retry. Only a check that says "up to date" clears it.
 */
export function useUpdater() {
  const [state, setState] = useState<UpdateState>({ kind: "idle" });
  const [version, setVersion] = useState<string | null>(null);
  const [offered, setOffered] = useState<OfferedUpdate | null>(null);
  const pending = useRef<Update | null>(null);
  const installing = useRef(false);

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch((err: unknown) => console.warn("getVersion failed", err));
  }, []);

  const checkForUpdate = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (installing.current) return;
    setState({ kind: "checking" });
    try {
      const update = await check();
      // An install started while we were checking: its progress wins.
      if (installing.current) return;
      pending.current = update;
      const found = update ? { version: update.version, notes: update.body } : null;
      setOffered(found);
      setState(found ? { kind: "available", ...found } : { kind: "upToDate" });
    } catch (err) {
      if (installing.current) return;
      setState(
        silent ? { kind: "idle" } : { kind: "error", step: "check", message: messageOf(err) },
      );
    }
  }, []);

  const install = useCallback(async () => {
    const update = pending.current;
    if (!update || installing.current) return;
    installing.current = true;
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
      installing.current = false;
      setState({ kind: "error", step: "install", message: messageOf(err) });
    }
  }, []);

  return { state, offered, version, check: checkForUpdate, install };
}
